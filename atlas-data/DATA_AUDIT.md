# Map Atlas 数据审计

由 `node atlas-data/scripts/build_map_atlas_catalog.mjs` 根据 [数据注册表](registry.json) 生成。使用 `--check` 检查目录和报告是否与源文件一致。

共 56 个登记文件，大小和 SHA-256 均匹配注册表。另记录 18 个投影变体的大小和摘要，用于发现文件变化。

注册表对所有条目均标记允许再分发。程序检查来源、许可与署名字段是否齐全，未独立复核授权范围。

## ne-110m-countries

- [Natural Earth 1:110m Admin 0 Countries](datasets/natural-earth-110m/countries.geojson) · geojson · 2026-12-18
- [Natural Earth](https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_admin_0_countries.geojson) · [Public Domain](https://www.naturalearthdata.com/about/terms-of-use/)
- 署名　Made with Natural Earth. Free vector and raster map data @ naturalearthdata.com.
- 838726 B · SHA-256 `6866c877d39cba9c357620878839b336d569f8c662d3cfab4cb1dbe2d39c977f`
- 1:110m generalization; small islands and boundary disputes are simplified.
- POP_EST and GDP_MD are Natural Earth estimates, not official statistics.

## oceanhub-pilot-countries

- [OceanHub 公开种子国家机会图（Natural Earth 1:110m 国界）](datasets/oceanhub-pilot/oceanhub-pilot-countries.geojson) · geojson · oceanhub-seed-snapshot-2026-12-04
- [OceanHub project (liuh886/OceanHub) / Natural Earth](https://github.com/liuh886/OceanHub/blob/main/src/data/opportunity-map/seed.ts) · [OceanHub project sample data (public seed) + Natural Earth Public Domain](https://www.naturalearthdata.com/about/terms-of-use/)
- 署名　OceanHub public sample seed (isSample=true) github.com/liuh886/OceanHub; Made with Natural Earth.
- 75047 B · SHA-256 `cf668d6607b4dcc7b974cbde6a130a6e41e6329577fb3988de69b48c3b4642a5`
- Public sample data only (isSample=true, visibility=public) from OceanHub seed; not real tenders or verified market intelligence.
- All 29 OceanHub seed countries matched Natural Earth 1:110m geometry (0 unmatched); Norway joined via ISO_A2_EH because NE ISO_A2 is -99.
- closingSoonCount uses OceanHub's 14-day rule (tender/bidding only) at fixed snapshot clock 2026-12-04T00:00:00Z; recompute for live views.
- openOpportunityCount = lifecycle in watch/identified/tender/bidding/submitted (matches OceanHub active pipeline); awarded/closed/cancelled excluded.
- knownValueUsd sums only non-null valueUsdEst sample estimates; valueKnownCount reports how many records contributed.
- marketStageRank is an ordinal label encoding of the sample seed marketStage, not an observed metric.
- 1:110m generalization simplifies small islands and borders; small states may be omitted from Natural Earth 1:110m.

## oceanhub-pilot-opportunities

- [OceanHub 公开种子机会点（含坐标的公开样例）](datasets/oceanhub-pilot/oceanhub-pilot-opportunities.geojson) · geojson · oceanhub-seed-snapshot-2026-12-04
- [OceanHub project (liuh886/OceanHub)](https://github.com/liuh886/OceanHub/blob/main/src/data/opportunity-map/seed.ts) · [OceanHub project sample data (public seed, isSample=true)](https://github.com/liuh886/OceanHub)
- 署名　OceanHub public sample seed (isSample=true) github.com/liuh886/OceanHub
- 21982 B · SHA-256 `5fbd3b690f6854e09a7c5c435e20b0bc7d32ddbf62062c06182a765ca1d5777d`
- Coordinates are public sample data from OceanHub seed lat/lon (locationConfidence exact=5, approx=20); illustrative locations, not verified project sites.
- 3 country-confidence records (OH-OPP-2026-0005, OH-OPP-2026-0012, OH-OPP-2026-0022) have null lat/lon and are excluded; no coordinates were fabricated.
- All 28 OceanHub seed opportunities are isSample=true and visibility=public; 25 have coordinates and appear here; not real tenders.
- displayStatus is re-derived at snapshot clock 2026-12-04T00:00:00Z with OceanHub's 14-day rule (3 tender/bidding records become closing_soon).
- valueUsdEst is null where the sample seed does not disclose a value; valueCurrency keeps the seed's original currency while valueUsdEst is its USD estimate.

## me-market-225

- [225 中东区域市场示意（World Bank WDI + Natural Earth 1:50m）](datasets/me-market-225/me-market-225.geojson) · geojson · WDI-snapshot-2026-12-16+NE50m
- [World Bank (WDI) / Natural Earth](https://api.worldbank.org/v2/en/indicator/NY.GDP.PCAP.CD?downloadformat=csv) · [CC BY 4.0 (World Bank Open Data) + Natural Earth Public Domain](https://creativecommons.org/licenses/by/4.0/)
- 署名　World Development Indicators, World Bank (CC BY 4.0); Made with Natural Earth. Modifications: joined indicators to NE 1:50m geometry, rounded values, added illustrative score.
- 60569 B · SHA-256 `9838f05e9a106acc250eeab5f19f7dac9397b6b609f100dbf9ec7912b0f057a9`
- Public indicators from World Bank WDI snapshot updated 2026-12-16 (accessed 2026-12-18); values rounded for display. Not official 225 judgments.
- Oil rents: WDI latest year is 2021 for most countries, but 2020 is used for coverage (10/11, Kuwait included); Yemen missing after 2018 -> null.
- Yemen has no WDI GDP per capita / GDP for 2023 or oil rents 2020 in this snapshot -> null fields, not fabricated.
- illustrative_resource_market_score is ILLUSTRATIVE ONLY: equal-weight percentile blend of GDP per capita 2023 and oil rents 2020 among countries with both; not an official index.
- Geometry from Natural Earth 1:50m Admin 0 Countries (Public Domain), downloaded 2026-12-18; includes Bahrain, which is absent from NE 1:110m.
- Country boundaries and names follow Natural Earth; disputed borders are simplified and not authoritative.

## me-market-225-points

- [225 中东区域市场锚点（Natural Earth 标注点 + World Bank WDI）](datasets/me-market-225/me-market-225-points.geojson) · geojson · WDI-snapshot-2026-12-16+NE50m
- [World Bank (WDI) / Natural Earth](https://api.worldbank.org/v2/en/indicator/NY.GDP.PCAP.CD?downloadformat=csv) · [CC BY 4.0 (World Bank Open Data) + Natural Earth Public Domain](https://creativecommons.org/licenses/by/4.0/)
- 署名　World Development Indicators, World Bank (CC BY 4.0); Made with Natural Earth. Modifications: joined indicators to NE 1:50m label points, rounded values, added illustrative score.
- 9627 B · SHA-256 `bda8df5484ff137614c80b3a56b496ed46cf9a45a7744f3f4dcf2d50e8b6e4b1`
- Point coordinates are Natural Earth 1:50m LABEL_X/LABEL_Y cartographic label anchors, not capitals, project sites or exact facilities.
- One point per country (11); is_qatar_anchor=true for QAT only; all 11 countries incl. Bahrain are present.
- Indicators from World Bank WDI snapshot 2026-12-16 (accessed 2026-12-18): GDP/population 2023, oil rents 2020; Yemen fields null where missing.
- illustrative_resource_market_score is ILLUSTRATIVE ONLY (same formula as me-market-225): equal-weight percentile blend of GDP per capita 2023 and oil rents 2020; not official.
- Public illustration dataset for the 225 regional market pilot; not an official 225 market assessment.

## me-region-protomaps

- [Protomaps Basemap v4.15.2 — Middle East regional extract (20261217 build, z0–8)](datasets/pmtiles/me-region-protomaps-20261217-z8.pmtiles) · pmtiles · Protomaps v4.15.2 build 20261217 (bbox 24,11,65,40; z0–8)
- [Protomaps (protomaps.com) / OpenStreetMap contributors](https://build.protomaps.com/20261217.pmtiles) · [ODbL 1.0 Produced Work (OpenStreetMap data) / BSD-3-Clause (Protomaps)](https://opendatacommons.org/licenses/odbl/1-0/)
- 署名　© OpenStreetMap contributors · Protomaps Basemap (protomaps.com)
- 16547313 B · SHA-256 `677edfbedb420945966000efd9ac7a1614b2bfc85262e0f7033bebb347399d6c`
- Regional extract (bbox 24,11,65,40; minzoom 0, maxzoom 8) of https://build.protomaps.com/20261217.pmtiles via go-pmtiles v1.31.2 extract.
- Attribution required: © OpenStreetMap contributors · Protomaps Basemap (protomaps.com); PMTiles metadata retains OpenStreetMap attribution.
- Daily build URLs change; version pinned to 20261217 (v4.15.2, OSM replication 2026-12-17) in local cache.
- Vector tile CRS is Web Mercator (EPSG:3857); tiles are MapLibre/PMTiles-compatible MVT, z0–8. No external tile requests needed at runtime.
- Data derived from OpenStreetMap (ODbL) and Natural Earth (Public Domain); check ODbL attribution/share-alike obligations before redistribution.

## europe-countries-50m

- [Natural Earth 1:50m countries — Europe clip](datasets/europe/countries-50m-europe.geojson) · geojson · 2026-12-18
- [Natural Earth](https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_countries.geojson) · [Public Domain](https://www.naturalearthdata.com/about/terms-of-use/)
- 署名　Natural Earth
- 286061 B · SHA-256 `81e0d8bb001fb74239c82c11e3592314be2202c18ce50f392b850312517500a1`
- Generalised 1:50m geometry; simplified tolerance 0.015° for web/report performance.

## europe-graticule-2deg

- [Europe 2° graticule lines](datasets/europe/graticule-2deg-europe.geojson) · geojson · 2026-12-18
- [Storytelling Map / Map Atlas](https://github.com/liuh886/storytelling-map/tree/main/atlas-data/scripts/prepare_europe_atlas.py) · [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)
- 署名　Map Atlas (curated illustrative geometry)
- 11565 B · SHA-256 `2f91449d8896dc48964ea15dbb0620cba0303945f48bfdbbbaf1dc5d362c5336`

## europe-bathymetry

- [Europe bathymetry depth DEM (ETOPO1 1′, Web Mercator rows)](datasets/europe/bathymetry-europe.webp) · raster · 2026-12-18
- [NOAA National Centers for Environmental Information](https://coastwatch.pfeg.noaa.gov/erddap/griddap/etopo180) · [Public Domain (U.S. Government work)](https://www.ngdc.noaa.gov/mgg/global/global.html)
- 署名　NOAA National Centers for Environmental Information (ETOPO1)
- 200718 B · SHA-256 `3e83c493074be9d898e84f4d8a7b56b5024acf995f4464b33ea62c575295c6e7`
- [equirectangular](datasets/europe/bathymetry-europe.equirectangular.webp) · 158522 B · SHA-256 `adaeff5ff47869805d2e5944c42f36c275fcf1d35e0ac2f61c8dafa9253d7bb2`
- [equal-area](datasets/europe/bathymetry-europe.equal-area.webp) · 186216 B · SHA-256 `68a31e062a644bd3a37f74908209168ce7862ecbe1e86bcc9baa86a4faa7bfe8`
- 1 arc-minute (~1.8 km) grid; display ramp is illustrative, not for navigation or engineering depth design.

## europe-shallow-0-5m

- [Europe 0–5 m shallow-water zones (derived from ETOPO1)](datasets/europe/shallow-0-5m-europe.geojson) · geojson · 2026-12-18
- [NOAA National Centers for Environmental Information](https://coastwatch.pfeg.noaa.gov/erddap/griddap/etopo180) · [Public Domain (U.S. Government work)](https://www.ngdc.noaa.gov/mgg/global/global.html)
- 署名　NOAA National Centers for Environmental Information (ETOPO1)
- 437602 B · SHA-256 `da1be5ca9c2083d38802d8e83160ef9e1b1c5cd25a8d2f62bb5deac16a0292f4`
- Derived from 2' cell union; approximate coastal outline suitable for thematic overview only.

## europe-heatflow

- [Europe heat-flow surface (IHFC data, local IDW interpolation, Web Mercator rows)](datasets/europe/heatflow-europe.webp) · raster · 2026-12-18
- [International Heat Flow Commission (IHFC)](https://www.heatflow.world/fileadmin/downloads/_DATA_ACCESS_Download_R2024_shapefile.rar) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- 署名　IHFC Global Heat Flow Database R2024
- 168478 B · SHA-256 `40188732d9d203811a0e2cc9899c73956da9a9d6aa32b7bf94e9759c1a5d7475`
- [equirectangular](datasets/europe/heatflow-europe.equirectangular.webp) · 141768 B · SHA-256 `021606a3149b4a63bec34f832ef269ad64b061b21d348d25a5f63842970f5e53`
- [equal-area](datasets/europe/heatflow-europe.equal-area.webp) · 154774 B · SHA-256 `c031fd55170878b9ab93e5017aeb2f7e4c8f6438bf7fef46dc8afa0440f57377`
- Interpolation is illustrative and not the official IHFC heat-flow map; local values depend on sample density.

## europe-geothermal-basins

- [European geothermal basins (illustrative outlines)](datasets/europe/geothermal-basins.geojson) · geojson · 2026-12-18
- [Storytelling Map / Map Atlas](https://github.com/liuh886/storytelling-map/tree/main/atlas-data/scripts/prepare_europe_atlas.py) · [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)
- 署名　Map Atlas (curated illustrative geometry)
- 10472 B · SHA-256 `874b66d3af974fbbbcbb8911d50f63fe574319a25e535d47520b8e33e99a85c0`
- Basin boundaries are simplified illustrative ellipses/polygons, not geological survey boundaries.

## europe-geothermal-sites

- [European geothermal project sites (indicative points)](datasets/europe/geothermal-sites.geojson) · geojson · 2026-12-18
- [Storytelling Map / Map Atlas](https://github.com/liuh886/storytelling-map/tree/main/atlas-data/scripts/prepare_europe_atlas.py) · [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)
- 署名　Map Atlas (curated illustrative geometry)
- 4051 B · SHA-256 `65e26c4656002084f98c63281c6fae9863ebf413824ab34bd62a93f60c62a800`
- Points are approximate city/project reference locations compiled for method demonstration.

## europe-geothermal-labels

- [European geothermal callout and region labels](datasets/europe/geothermal-labels.geojson) · geojson · 2026-12-18
- [Storytelling Map / Map Atlas](https://github.com/liuh886/storytelling-map/tree/main/atlas-data/scripts/prepare_europe_atlas.py) · [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)
- 署名　Map Atlas (curated illustrative geometry)
- 6142 B · SHA-256 `64e6b56a22a849b7018f8871fd057236c4ca50fce8353c7177ff6bfefa8b1cb1`

## europe-tz-projects

- [Europe TZ project polygons (Denmark sites + illustrative extension candidates)](datasets/europe/tz-projects-europe.geojson) · geojson · 2026-12-18
- [Storytelling Map / Map Atlas](https://github.com/liuh886/storytelling-map/tree/main/atlas-data/scripts/prepare_europe_atlas.py) · [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)
- 署名　Map Atlas (curated illustrative geometry)
- 24142 B · SHA-256 `86dc0072c251e3c7d8136c43700921fcab4bc3343c1b8e7a814ac141c523e9a4`
- Denmark polygons are approximate illustrative shapes; Europe extension zones are candidates only, not granted licences.

## europe-tz-labels

- [Europe TZ callout and region labels](datasets/europe/tz-labels-europe.geojson) · geojson · 2026-12-18
- [Storytelling Map / Map Atlas](https://github.com/liuh886/storytelling-map/tree/main/atlas-data/scripts/prepare_europe_atlas.py) · [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)
- 署名　Map Atlas (curated illustrative geometry)
- 5938 B · SHA-256 `f9e947a6f5c8b764fb380e900ce1550e0b1d6639aec0d04484a93d34822d255c`

## cee-basins

- [CEE/Ukraine oil & gas basins (illustrative outlines)](datasets/europe/cee-basins.geojson) · geojson · 2026-12-18
- [Storytelling Map / Map Atlas](https://github.com/liuh886/storytelling-map/tree/main/atlas-data/scripts/prepare_europe_atlas.py) · [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)
- 署名　Map Atlas (curated illustrative geometry)
- 10096 B · SHA-256 `77f220fe32fa21efb10b06489a2bb45bec26900e6828c0a64000784a759e7a93`
- Basin boundaries are simplified illustrative shapes, not official geological or licence boundaries.

## cee-pipelines

- [CEE–Ukraine trunk pipeline corridor (illustrative route)](datasets/europe/cee-pipelines.geojson) · geojson · 2026-12-18
- [Storytelling Map / Map Atlas](https://github.com/liuh886/storytelling-map/tree/main/atlas-data/scripts/prepare_europe_atlas.py) · [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)
- 署名　Map Atlas (curated illustrative geometry)
- 756 B · SHA-256 `e267853f4f4e14ed67111f2754e86c9efed3339e85d1813af063a27d9d99343a`
- Schematic corridor, not an engineering route or cadastral geometry.

## cee-points

- [CEE/Ukraine oil & gas fields, UGS and 3D exploration blocks (indicative points)](datasets/europe/cee-points.geojson) · geojson · 2026-12-18
- [Storytelling Map / Map Atlas](https://github.com/liuh886/storytelling-map/tree/main/atlas-data/scripts/prepare_europe_atlas.py) · [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)
- 署名　Map Atlas (curated illustrative geometry)
- 8956 B · SHA-256 `8901988382852f4b012c7edaa4db7c6a2c4f70286c7b7bac8e03bc75fad6e45d`
- Positions are indicative reference points for method demonstration, not asset-level locations.

## cee-labels

- [CEE/Ukraine callout and region labels](datasets/europe/cee-labels.geojson) · geojson · 2026-12-18
- [Storytelling Map / Map Atlas](https://github.com/liuh886/storytelling-map/tree/main/atlas-data/scripts/prepare_europe_atlas.py) · [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)
- 署名　Map Atlas (curated illustrative geometry)
- 6611 B · SHA-256 `0759ceba073fd2eef8ad96db627cfe2a5cffc78c904ac1ca69db2859868a986b`

## world-countries-50m

- [Natural Earth 1:50m countries — world](datasets/europe/countries-50m-world.geojson) · geojson · 2026-12-18
- [Natural Earth](https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_countries.geojson) · [Public Domain](https://www.naturalearthdata.com/about/terms-of-use/)
- 署名　Natural Earth
- 917770 B · SHA-256 `07604c65a264f308bdfabb9f0a0b4547da9bc6a3836fa6e2b6bcb9235d0106e2`
- Generalised 1:50m geometry; simplified tolerance 0.03°; Antarctica omitted.

## world-graticule-30deg

- [World 30° graticule lines](datasets/europe/graticule-30deg-world.geojson) · geojson · 2026-12-18
- [Storytelling Map / Map Atlas](https://github.com/liuh886/storytelling-map/tree/main/atlas-data/scripts/prepare_europe_atlas.py) · [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)
- 署名　Map Atlas (curated illustrative geometry)
- 2907 B · SHA-256 `b902fe680462ac10bb3a8dbe8b6e20519ffc7b1562dec5f729200d791266cf77`

## world-bathymetry

- [World bathymetry depth DEM (ETOPO1 0.1°, Web Mercator rows)](datasets/europe/bathymetry-world.webp) · raster · 2026-12-18
- [NOAA National Centers for Environmental Information](https://coastwatch.pfeg.noaa.gov/erddap/griddap/etopo180) · [Public Domain (U.S. Government work)](https://www.ngdc.noaa.gov/mgg/global/global.html)
- 署名　NOAA National Centers for Environmental Information (ETOPO1)
- 557916 B · SHA-256 `63035f2a94b9a85443ccbeddbd2cef5a2b616dd94c1cf9791feec6b903f6222a`
- [equirectangular](datasets/europe/bathymetry-world.equirectangular.webp) · 494542 B · SHA-256 `21b985060be01678465fd6f75f9edceb27beb8d2bfb94929ef65d4fbe459c9b5`
- [equal-area](datasets/europe/bathymetry-world.equal-area.webp) · 543786 B · SHA-256 `1c3cb7d2772b6e909b5e42b94f595dde6dc98a3eefee22a6f058e6d390521cd3`
- 0.1° (~11 km at equator) overview grid pre-warped to Web Mercator rows; display ramp and relief shading illustrative; not for navigation or engineering siting.

## world-shallow-0-5m

- [World 0–5 m shallow-water zones (0.6° overview from ETOPO1)](datasets/europe/shallow-0-5m-world.geojson) · geojson · 2026-12-18
- [NOAA National Centers for Environmental Information](https://coastwatch.pfeg.noaa.gov/erddap/griddap/etopo180) · [Public Domain (U.S. Government work)](https://www.ngdc.noaa.gov/mgg/global/global.html)
- 署名　NOAA National Centers for Environmental Information (ETOPO1)
- 359326 B · SHA-256 `59c312b1cf4acb8ac2f2d176d41cf8afc91d98a8ed9b418c10152c365a8a5300`
- World overview aggregation (0.6°); use the Europe detailed layer for close-up. Not for navigation or engineering siting.

## world-tz-projects

- [World TZ project polygons (Denmark sites + Europe & global illustrative candidates)](datasets/europe/world-tz-projects.geojson) · geojson · 2026-12-18
- [Storytelling Map / Map Atlas](https://github.com/liuh886/storytelling-map/tree/main/atlas-data/scripts/prepare_europe_atlas.py) · [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)
- 署名　Map Atlas (curated illustrative geometry)
- 64768 B · SHA-256 `283791ce57fbf2f2e538f970d9e0f17463cb42126df7b0fd0b69b9c3398e71d6`
- Denmark polygons are approximate illustrative shapes; all other zones are candidate areas only, not granted licences or confirmed projects.

## coastal-china-cities

- [China coastal cities — polygons with 2025 statistics](datasets/coastal-china/coastal-cities-china.geojson) · geojson · 2026-12-19
- [Storytelling Map / coastal-cities](https://github.com/liuh886/storytelling-map/tree/main/coastal-cities) · [Project public dataset (existing coastal-cities page)](https://github.com/liuh886/storytelling-map/tree/main/coastal-cities)
- 署名　中国沿海城市专题 · Storytelling Map
- 193018 B · SHA-256 `323f00671831584c8eb68d44d54a2394507c79f53edee4c12b1510834bb1fa6b`
- Trend and age structure are graded judgements from the legacy topic dataset, not census values; city boundaries are simplified illustrative cartography.

## coastal-china-points

- [China coastal cities — point anchors with statistics](datasets/coastal-china/coastal-cities-points.geojson) · geojson · 2026-12-19
- [Storytelling Map / coastal-cities](https://github.com/liuh886/storytelling-map/tree/main/coastal-cities) · [Project public dataset (existing coastal-cities page)](https://github.com/liuh886/storytelling-map/tree/main/coastal-cities)
- 署名　中国沿海城市专题 · Storytelling Map
- 45789 B · SHA-256 `e8f549de5ab7081207f5f360ca0b9739c5e1a8336e13cbbe85af8ea130761e0b`

## coastal-china-flows

- [China coastal cities — illustrative migration corridors (curved arcs)](datasets/coastal-china/coastal-china-flows.geojson) · geojson · 2026-12-19
- [Storytelling Map / coastal-cities](https://github.com/liuh886/storytelling-map/tree/main/coastal-cities) · [Project public dataset (existing coastal-cities page)](https://github.com/liuh886/storytelling-map/tree/main/coastal-cities)
- 署名　中国沿海城市专题 · Storytelling Map
- 13511 B · SHA-256 `e6059a2b64f0cd058a64d93525420b315b93110db0427ab114cb20d4ec9bf573`
- Illustrative migration-inflow corridors from the legacy topic page, not OD survey data.

## coastal-china-base-labels

- [China coastal cities — region and sea labels](datasets/coastal-china/coastal-china-base-labels.geojson) · geojson · 2026-12-19
- [Storytelling Map / coastal-cities](https://github.com/liuh886/storytelling-map/tree/main/coastal-cities) · [Project public dataset (existing coastal-cities page)](https://github.com/liuh886/storytelling-map/tree/main/coastal-cities)
- 署名　中国沿海城市专题 · Storytelling Map
- 3500 B · SHA-256 `769414c7fecd2243785d1c7e5dd1682dcc5d925d46c82381ff2f5d37419195bb`

## coastal-china-economy-labels

- [China coastal cities — economy callouts](datasets/coastal-china/coastal-china-economy-labels.geojson) · geojson · 2026-12-19
- [Storytelling Map / coastal-cities](https://github.com/liuh886/storytelling-map/tree/main/coastal-cities) · [Project public dataset (existing coastal-cities page)](https://github.com/liuh886/storytelling-map/tree/main/coastal-cities)
- 署名　中国沿海城市专题 · Storytelling Map
- 3010 B · SHA-256 `989ad2bd7f896dfdb0dfc26541c3e6a5e34855f9ff36dddeb37ec9b6d5100ae0`

## coastal-china-people-labels

- [China coastal cities — population callouts](datasets/coastal-china/coastal-china-people-labels.geojson) · geojson · 2026-12-19
- [Storytelling Map / coastal-cities](https://github.com/liuh886/storytelling-map/tree/main/coastal-cities) · [Project public dataset (existing coastal-cities page)](https://github.com/liuh886/storytelling-map/tree/main/coastal-cities)
- 署名　中国沿海城市专题 · Storytelling Map
- 3148 B · SHA-256 `76833736e339a2f188c05456cb1f716f58fc1f91e37eae28d96b762a7e7ced25`

## coastal-china-culture-labels

- [China coastal cities — dialect callouts](datasets/coastal-china/coastal-china-culture-labels.geojson) · geojson · 2026-12-19
- [Storytelling Map / coastal-cities](https://github.com/liuh886/storytelling-map/tree/main/coastal-cities) · [Project public dataset (existing coastal-cities page)](https://github.com/liuh886/storytelling-map/tree/main/coastal-cities)
- 署名　中国沿海城市专题 · Storytelling Map
- 3732 B · SHA-256 `d9c654ae6787facd5ed4f0ba5bd1ba9bbc325cb7e97f975283ef9fec9b16d64a`

## china-provinces-50m

- [Natural Earth 1:50m China provinces — coastal clip](datasets/coastal-china/china-provinces-50m.geojson) · geojson · 2026-12-19
- [Natural Earth](https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_1_states_provinces_lakes.geojson) · [Public Domain](https://www.naturalearthdata.com/about/terms-of-use/)
- 署名　Natural Earth
- 101942 B · SHA-256 `7ddda833f864efcfc9385b6911ac99d284d4da83a3df0fa2510c50c309441fb8`
- Generalised 1:50m geometry; simplified tolerance 0.015°.

## china-coast-graticule-2deg

- [China coast 2° graticule lines](datasets/coastal-china/china-coast-graticule-2deg.geojson) · geojson · 2026-12-19
- [Storytelling Map / Map Atlas](https://github.com/liuh886/storytelling-map/tree/main/atlas-data/scripts/prepare_coastal_china.py) · [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)
- 署名　Map Atlas (curated illustrative geometry)
- 4779 B · SHA-256 `0aae7eb8772c4d7a06306ad42955c996b1440cee2dd03a94fe10231aa6d79f16`

## china-coast-bathymetry

- [China coast bathymetry depth DEM (ETOPO1 0.05°, Web Mercator rows)](datasets/coastal-china/bathymetry-china-coast.webp) · raster · 2026-12-19
- [NOAA National Centers for Environmental Information](https://coastwatch.pfeg.noaa.gov/erddap/griddap/etopo180) · [Public Domain (U.S. Government work)](https://www.ngdc.noaa.gov/mgg/global/global.html)
- 署名　NOAA National Centers for Environmental Information (ETOPO1)
- 76164 B · SHA-256 `6f6020cb3e70456b2a171ed30b56a06cabe60d102bf2ac4466024eafb7c4de37`
- [equirectangular](datasets/coastal-china/bathymetry-china-coast.equirectangular.webp) · 71900 B · SHA-256 `9ce40f58771f00af8f484804a670f7d03c237c1064c8a0d70dbd6414cb2672f3`
- [equal-area](datasets/coastal-china/bathymetry-china-coast.equal-area.webp) · 100548 B · SHA-256 `741da7e1f27a8b270d5d55aca21ccb513c9c8bd2fcd719b845279ec6d6360189`
- 0.05° (~5.5 km) overview grid pre-warped to Web Mercator rows; display ramp illustrative, not for navigation or engineering siting.

## world-geothermal-projects

- [Global geothermal power projects (GEM GGPT 2026-03, project aggregation)](datasets/global-oil-gas/world-geothermal-projects.geojson) · geojson · 2026-12-21
- [Global Energy Monitor](https://globalenergymonitor.org/projects/global-geothermal-power-tracker/) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- 署名　Global Energy Monitor — Global Geothermal Power Tracker (March 2026), CC BY 4.0
- 196981 B · SHA-256 `6554ccc456c454711e947b27eb433da69632c2ddb8974abe80eb7ddeb92a72bd`
- Unit records aggregated to project locations (mean coordinates where units differ); capacity is the sum of unit capacity (MW); status categories collapse operating / construction-planned / paused-cancelled-retired.

## world-ccus-facilities

- [Global CCUS facilities (CCUS Policy Hub 2026-Q2, merged by coordinate)](datasets/global-oil-gas/world-ccus-facilities.geojson) · geojson · 2026-12-21
- [CCUS Policy Hub (Liu, Zhihao)](https://liuh886.github.io/ccus-policy-hub/data/facilities.json) · [CCUS Policy Hub public dataset (MIT code; records cite IEA CCUS Projects Database 2026 + manual curation)](https://github.com/liuh886/ccus-policy-hub/blob/main/LICENSE)
- 署名　CCUS Policy Hub — Liu, Zhihao (Zenodo 10.5281/zenodo.21110615); facility records: IEA CCUS Projects Database 2026 + manual curation
- 180076 B · SHA-256 `8cee1fb889764a5413466188f3b351bde19e5deb13be6e6efb62003a0fa3adc8`
- Records merged by shared coordinate; many are state/country approximations, not exact locations; capacity sums may overlap; data as of 2026-10-28 (CCUS Policy Hub 2026-Q2, IEA CCUS Projects Database 2026 + manual curation).
- Licensing note: CCUS Policy Hub repository MIT license covers code; verify upstream IEA CCUS Projects Database terms before commercial redistribution.

## world-oil-gas-extraction

- [Global oil & gas extraction areas (GEM GOGET 2026-03)](datasets/global-oil-gas/oil-gas-extraction.geojson) · geojson · 2026-12-21
- [Global Energy Monitor](https://globalenergymonitor.org/projects/global-oil-gas-extraction-tracker/) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- 署名　Global Energy Monitor — Global Oil & Gas Extraction Tracker (March 2026), CC BY 4.0
- 2872495 B · SHA-256 `d9440c41e5bee3b863b7ac962e01d43ef92bbddd9a2fce036f6d2f20e75e5ffb`
- One point per extraction area; 213 'not found' and 6 underground gas storage records excluded; capacity is reported production in million boe/y where available; point accuracy varies (exact / approximate / country-level).

## world-tz-shallow-water

- [Global TZ shallow water 0–5 m (ETOPO1 0.1°, Web Mercator rows, RGBA mask)](datasets/global-oil-gas/tz-shallow-water.webp) · raster · 2026-12-21
- [NOAA National Centers for Environmental Information](https://coastwatch.pfeg.noaa.gov/erddap/griddap/etopo180) · [Public Domain (U.S. Government work)](https://www.ngdc.noaa.gov/mgg/global/global.html)
- 署名　NOAA National Centers for Environmental Information (ETOPO1)
- 22230 B · SHA-256 `cfd54258301c2a9c811b3332b23a71af542d905f86fc485eee995c03ac71fb35`
- [equirectangular](datasets/global-oil-gas/tz-shallow-water.equirectangular.webp) · 21608 B · SHA-256 `c5d2111fa705c8c146c2641384f1c737564c34b15983418bb23565a41ebadbdb`
- [equal-area](datasets/global-oil-gas/tz-shallow-water.equal-area.webp) · 21198 B · SHA-256 `589eed0af46c5e4934dfaa023af6b2250cad06e8733469cc4d559605add4634e`
- 0.1° (~11 km at equator) raster mask of ETOPO1 cells with -5 m ≤ elevation < 0, re-warped to Web Mercator rows; crisp coastal shallow-water belt, no buffer inflation; overview only, not for navigation.

## world-rivers-10m

- [World rivers & lake centerlines (Natural Earth 1:10m, simplified)](datasets/world/rivers-10m.geojson) · geojson · 2026-12-21
- [Natural Earth](https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_rivers_lake_centerlines.geojson) · [Public Domain](https://www.naturalearthdata.com/about/terms-of-use/)
- 署名　Made with Natural Earth
- 1808383 B · SHA-256 `a49f117857628d5aeb8829b2558f0aed723dba71765ea99f1e1e9da326c08bc4`
- Simplified Natural Earth 1:10m overview (0.01° tolerance); major rivers and lake centerlines only — not a navigation or hydrological dataset.

## coastal-china-dossiers

- [China coastal cities — interactive dossier cards (54 cities + Taiwan aggregate)](datasets/coastal-china/coastal-cities-dossiers.geojson) · geojson · 2026-12-19
- [Storytelling Map / coastal-cities](https://github.com/liuh886/storytelling-map/tree/main/coastal-cities) · [Project public dataset (existing coastal-cities page)](https://github.com/liuh886/storytelling-map/tree/main/coastal-cities)
- 署名　中国沿海城市专题 · Storytelling Map
- 211196 B · SHA-256 `42644f255616981dd21edbff61f973cb9177d0a4b02b0809bdc8cf4823144b5a`
- Narrative text is the original Chinese research compilation; Taiwan is an approximate region-level aggregate for atlas coverage, not a prefecture-level city or official statistical release.

## world-night-lights

- [Global night lights glow (NASA Earth at Night 2012, RGBA raster)](datasets/global-layers/night-lights.webp) · raster · 2026-12-21
- [NASA Earth Observatory](https://visibleearth.nasa.gov/images/79765/earth-at-night) · [Public Domain (NASA)](https://www.nasa.gov/nasa-brand-center/images-and-media/)
- 署名　NASA Earth Observatory — Earth at Night 2012 (Suomi NPP VIIRS)
- 210750 B · SHA-256 `85a150c9860172992b1b17f33c116f70ed29dd19475b708910a1e6e0c0456705`
- [equirectangular](datasets/global-layers/night-lights.equirectangular.webp) · 157482 B · SHA-256 `8fe39b7e4cc6a5fb05129242200fd5540adfbb035c3c0c9222dc70842fe04dab`
- [equal-area](datasets/global-layers/night-lights.equal-area.webp) · 232376 B · SHA-256 `d1683508a314daf30f18cbde091fc801536663a5a3980d0d280dd8752594ab2a`
- 2012 NASA Earth at Night composite (not real-time); alpha/luminance processed for display; overview only.

## world-carbon-intensity

- [Global carbon emission intensity by country (OWID / Global Carbon Budget, 2022)](datasets/global-layers/world-carbon-intensity.geojson) · geojson · 2026-12-21
- [Our World in Data / Global Carbon Project](https://raw.githubusercontent.com/owid/co2-data/master/owid-co2-data.csv) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- 署名　Our World in Data — CO2 and Greenhouse Gas Emissions (Global Carbon Budget); Natural Earth for country geometry
- 949461 B · SHA-256 `ffbbbb0db8fa18b6e1d9a5675cdc5ee2137dfb6059bc3ef54b642def2d50d0d8`
- co2_per_gdp is the latest OWID value (2022) and is based on production emissions and GDP PPP; no-data countries/territories are shaded separately; display only.

## world-carbon-trade-flows

- [Global carbon trade flows — net-transfer pairing (OWID / GCP, 2024, illustrative)](datasets/global-layers/world-carbon-trade-flows.geojson) · geojson · 2026-12-21
- [Our World in Data / Global Carbon Project](https://raw.githubusercontent.com/owid/co2-data/master/owid-co2-data.csv) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- 署名　Our World in Data — CO2 and Greenhouse Gas Emissions (Global Carbon Budget); Natural Earth for country geometry
- 50382 B · SHA-256 `2015fb721340d3602d2131f0cf831e82ab79401effe7e01ea9e909b1911c6599`
- Arcs are illustrative pairings derived from net trade balances and minimum distance, NOT observed bilateral trade or a full MRIO result; residual/bilateral uncertainty is significant; display only.

## world-ocean-wind-streamlines

- [Near-real-time ocean surface wind streamlines (Metop-C ASCAT, 10 m, 3-day composite)](datasets/global-layers/ocean-wind-streamlines.geojson) · geojson · 2026-12-23
- [NOAA/NESDIS CoastWatch / NOAA NMFS SWFSC ERD](https://coastwatch.pfeg.noaa.gov/erddap/griddap/erdQCwindproducts3day.html) · [Public domain / free use & redistribution (NOAA CoastWatch)](https://www.noaa.gov/information-technology/open-data-dissemination)
- 署名　NOAA CoastWatch ERDDAP (Metop-C ASCAT / CoastWatch AOML near-real-time products)
- 84040 B · SHA-256 `8eef838a0957f808df0151691394cb3bdd98a0c645a14b78f29b49abd203c7ea`
- Near-real-time 3-day satellite composite snapshot (2026-12-20T12:00:00Z); ASCAT ocean-only winds, land/sea-ice gaps masked; not a forecast or marine navigation product; refresh with refresh_ocean_weather.py.

## world-ocean-current-streamlines

- [Near-real-time geostrophic surface current streamlines (NOAA CoastWatch, global)](datasets/global-layers/ocean-current-streamlines.geojson) · geojson · 2026-12-23
- [NOAA CoastWatch Caribb / NOAA AOML](https://coastwatch.pfeg.noaa.gov/erddap/griddap/miamicurrents.html) · [Public domain / free use & redistribution (NOAA CoastWatch)](https://www.noaa.gov/information-technology/open-data-dissemination)
- 署名　NOAA CoastWatch ERDDAP (Metop-C ASCAT / CoastWatch AOML near-real-time products)
- 66642 B · SHA-256 `e6a84233960be54df78a14207c48c369f7b214b3a3edc998476e3ea28b38f178`
- Near-real-time altimetry-derived geostrophic surface currents snapshot (2026-12-21T00:00:00Z); excludes wind-driven/Ekman and tidal components, coverage limited to ~64.7°N–64.7°S and valid ocean cells; display only; refresh with refresh_ocean_weather.py.

## world-eez-boundaries

- [全球 200 海里专属经济区边界线（Marine Regions EEZ v12）](datasets/maritime-energy/world-eez-boundaries.geojson) · geojson · v12-20231025-simp0.03
- [Flanders Marine Institute (VLIZ)](https://www.marineregions.org/) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- 署名　Flanders Marine Institute (2023). Maritime Boundaries Geodatabase v12 (CC BY 4.0, marineregions.org).
- 882122 B · SHA-256 `7fca05051ebc9b53b55255773b03dffbe1e52d72d0382f6679a6f60545c17e14`
- Simplified to 0.03° for web cartography; for visual reference only, not for legal or navigational delimitation.

## world-oil-gas-basins

- [全球油气沉积盆地（OGIM v2.5.1）](datasets/maritime-energy/world-oil-gas-basins.geojson) · geojson · ogim-2.5.1-simp0.05
- [Environmental Defense Fund (EDF) & MethaneSAT](https://zenodo.org/records/11660052) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- 署名　EDF & MethaneSAT — Oil and Gas Infrastructure Mapping (OGIM) v2.5.1 (CC BY 4.0, Zenodo 11660052).
- 717971 B · SHA-256 `5fee0c0dd8a1e44bec5f7c8640ec100422f5e6ec64c838675f6b0aa158e3d3af`
- Simplified to 0.05° for global overview; coverage varies by national geological survey reporting.

## world-oil-gas-license-blocks

- [全球公开油气矿权区块（多国官方聚合 v3）](datasets/maritime-energy/world-oil-gas-license-blocks.geojson) · geojson · merged-global-open-v3-20261229
- [EDF / EMODnet / UK NSTA / WA DEMIRS / US BOEM / Brazil ANP](https://emodnet.ec.europa.eu/en/human-activities) · [Mixed Open Data (CC BY 4.0 / CC BY-SA 4.0 / OGL v3.0 / Public Domain)](https://creativecommons.org/licenses/by/4.0/)
- 署名　US BOEM Gulf/Pacific/Alaska 2026-12 (Public Domain); EMODnet Active Licences 2026-05-07 (CC BY 4.0); UK NSTA England Onshore (Open Government Licence v3.0); WA DEMIRS-011 Petroleum Titles (CC BY 4.0); Brazil ANP (34 public shapefile rounds); Colombia ANH 2026-10; Indonesia BIG OneMap; Myanmar OD Mekong (CC BY-SA 4.0); Thailand DMF; Canada C-NLOPB 2026; Peru Osinergmin (2016); NZP&M 2026; EDF OGIM v2.5.1 (CC BY 4.0).
- 3575234 B · SHA-256 `886cc11ba3de1f20b3a9d2f0f8f5006ed21dc727d6bdbfe3c12dd1012988f63f`
- Covers publicly released official portals only; Middle East NOCs, Russia, and most of Africa/SE Asia remain uncovered.
- Single-country Norway & Denmark polygons from OGIM are replaced by fresher EMODnet active licences to avoid duplicates.
- Brazil ANP includes 34 official bid/open/pre-salt/cessao onerosa/mature shapefile archives (sectors excluded; deduplicated by normalized block name with newest rounds and OP4-2023 taking priority, plus IoU >= 0.85 check vs OP4-2023); SIRGAS 2000 / SAD69 geographic shift vs WGS84 is <60m.
- WA DEMIRS-011 (93 titles) and UK NSTA England Onshore (75 extant licences) have zero name or spatial overlap with prior OGIM/EMODnet records.
- BOEM Gulf of America source CRS is NAD27 (sub-30m shift vs WGS84, negligible at atlas scale); Pacific/Alaska O&G query returned 36 leases (30 P%, 6 Y%, 0 A%, wind leases excluded).

## world-offshore-platforms

- [全球海上油气平台（OGIM v2.5.1，排除已拆除）](datasets/maritime-energy/world-offshore-platforms.geojson) · geojson · ogim-2.5.1-active
- [Environmental Defense Fund (EDF) & MethaneSAT](https://zenodo.org/records/11660052) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- 署名　EDF & MethaneSAT — Oil and Gas Infrastructure Mapping (OGIM) v2.5.1 (CC BY 4.0, Zenodo 11660052).
- 1421678 B · SHA-256 `f6d5e9cb692a55aad58eeaa64bc642ae4029ac73ad1c3bff783e7c0bc63efcee`
- Excludes 4,597 records marked REMOVED in OGIM v2.5.1; records with unspecified status are retained as 'other'.

## world-onshore-oil-gas-facilities

- [全球陆地与沿海油气中下游设施（LNG·炼厂·储运终端，OGIM v2.5.1）](datasets/maritime-energy/world-onshore-oil-gas-facilities.geojson) · geojson · ogim-2.5.1-midstream
- [Environmental Defense Fund (EDF) & MethaneSAT](https://zenodo.org/records/11660052) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- 署名　EDF & MethaneSAT — Oil and Gas Infrastructure Mapping (OGIM) v2.5.1 (CC BY 4.0, Zenodo 11660052).
- 1686312 B · SHA-256 `b32a886e894d085716274c99a36f8344b1116628fe6182f6bd74e49adc34c4d6`
- Combines LNG facilities, crude oil refineries, and petroleum terminals to complement GEM upstream extraction points.

## europe-emodnet-installations

- [欧洲海上油气设施（EMODnet 2024）](datasets/maritime-energy/europe-emodnet-installations.geojson) · geojson · 2024-02-16
- [European Marine Observation and Data Network (EMODnet)](https://emodnet.ec.europa.eu/en/human-activities) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- 署名　EMODnet Human Activities — Offshore Installations 2024-02-16 (CC BY 4.0).
- 516530 B · SHA-256 `70d0d9359ab694e602d892d9d4f5bfdb2336e5fb1285b8c884120f793be36d76`
- Regional European dataset; overlaps geographically with global OGIM offshore platforms in European seas.

## world-offshore-wind

- [全球海上风电项目（GEM 2024-06）](datasets/maritime-energy/world-offshore-wind.geojson) · geojson · gem-wind-2024-06
- [Global Energy Monitor (GEM)](https://globalenergymonitor.org/projects/global-wind-power-tracker/) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- 署名　Global Energy Monitor — Global Wind Power Tracker, June 2024 (CC BY 4.0).
- 671761 B · SHA-256 `e951d58be66c2860b1fc3f4251a920ef623cc818a88227c3bc2c92b623506ecd`
- Filtered to Offshore installation types (hard mount, floating, mount unknown); onshore wind excluded.
- Location accuracy varies between exact and approximate as reported by GEM.

## vessel-density-global

- [全球船舶 AIS 活动密度（IMF / WBG 2015–2021）](datasets/maritime-energy/vessel-density-global.webp) · raster · imf-wbg-2015-2021-log1p
- [International Monetary Fund (IMF) & World Bank Group](https://datacatalog.worldbank.org/search/dataset/0037580/Global-Shipping-Traffic-Density) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- 署名　Global Shipping Traffic Density — IMF / World Bank Group (2015–2021 AIS, CC BY 4.0).
- 637586 B · SHA-256 `3464aa1f2ca11205ac0fe3865c0b599f36af421bb0830a2fa5c898523a5ecb38`
- [equirectangular](datasets/maritime-energy/vessel-density-global.equirectangular.webp) · 509092 B · SHA-256 `96faaec8a0bc3c78a4a5c60ac0a740e3af4df525ef421b02093a28bbddd24cb2`
- [equal-area](datasets/maritime-energy/vessel-density-global.equal-area.webp) · 779330 B · SHA-256 `fc7ffb5f32dbd2b49e5a9e90d01520251522e8c553804065a417852b0ea5003d`
- Derived from hourly AIS positions Jan 2015–Feb 2021 (overview resampled to ~0.16° and log1p-stretched to p99.6 for corridor visibility); historical baseline only, not real-time traffic.

## vessel-density-oilgas

- [全球油气海工活动密度（IMF / WBG 2015–2021）](datasets/maritime-energy/vessel-density-oilgas.webp) · raster · imf-wbg-2015-2021-log1p
- [International Monetary Fund (IMF) & World Bank Group](https://datacatalog.worldbank.org/search/dataset/0037580/Global-Shipping-Traffic-Density) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- 署名　Global Shipping Traffic Density — IMF / World Bank Group (2015–2021 AIS, CC BY 4.0).
- 35160 B · SHA-256 `43dbc027985d50c31098c5a2cb9fd9dc4011c36806e65524b749964aa569720e`
- [equirectangular](datasets/maritime-energy/vessel-density-oilgas.equirectangular.webp) · 24036 B · SHA-256 `e86b5346f0c3526261f1d0fa1c8f34fa7a670217d2f2a34cd7bbc7dae94fa532`
- [equal-area](datasets/maritime-energy/vessel-density-oilgas.equal-area.webp) · 30968 B · SHA-256 `9864e10f3454997abb792a265097d7c9551b1a6bf0c0c577d71973479131ceb0`
- Derived from hourly AIS positions Jan 2015–Feb 2021 (overview resampled to ~0.16° and log1p-stretched to p99.6 for corridor visibility); historical baseline only, not real-time traffic.

## vessel-density-fishing

- [全球渔船 AIS 活动密度（IMF / WBG 2015–2021）](datasets/maritime-energy/vessel-density-fishing.webp) · raster · imf-wbg-2015-2021-log1p
- [International Monetary Fund (IMF) & World Bank Group](https://datacatalog.worldbank.org/search/dataset/0037580/Global-Shipping-Traffic-Density) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- 署名　Global Shipping Traffic Density — IMF / World Bank Group (2015–2021 AIS, CC BY 4.0).
- 79860 B · SHA-256 `deaec863577eeb8b01ce832366b59eafdc2ed7c4ffa430e0670dd397963aba4f`
- [equirectangular](datasets/maritime-energy/vessel-density-fishing.equirectangular.webp) · 50720 B · SHA-256 `e1ee7b07b8738df744ec81f9b2aecf79aa7ef5cb526544c8396fefe7bf860d1f`
- [equal-area](datasets/maritime-energy/vessel-density-fishing.equal-area.webp) · 62060 B · SHA-256 `f6f58739a6bb26a7bf40d972ec40b065653f73120976fa2f1b50a630eef2ae79`
- Derived from hourly AIS positions Jan 2015–Feb 2021 (overview resampled to ~0.16° and log1p-stretched to p99.6 for corridor visibility); historical baseline only, not real-time traffic.
