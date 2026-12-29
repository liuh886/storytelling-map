# 数据准备与输入快照

从仓库根目录运行以下命令。准备脚本沿用各自原有命令行参数。

```powershell
python atlas-data/scripts/lib/sources.py
$env:ATLAS_OFFLINE = "1"
python -m unittest discover -s atlas-data/tests -p 'test_*.py'
```

第一条命令只读检查本地完整缓存。单元测试无需真实缓存，需 Python 3.10+、NumPy、SciPy、Pillow 和 Node 24。运行完整准备脚本还需 Shapely，首次解包 IHFC 需要 7-Zip。

## 输入锁定

`scripts/lib/sources.lock.json` 以 `.cache/` 下的相对路径为键，记录本机已有快照的请求 URL、字节数及 SHA-256，覆盖外部下载和解包后的 IHFC DBF。脚本每次使用前检查缓存。缺失时默认尝试下载，只有 URL 和字节内容都匹配才会写入缓存。设置 `ATLAS_OFFLINE=1` 禁止下载。CCUS 汇总文件仅用于可选核对，不影响实际数据，核对失败会输出提示。

锁文件没有保存原始数据，也不能证明快照对应上游某个提交。应在允许保存的本地位置留存原始缓存。上游分支或动态接口响应变化时，即使只变化了 NetCDF 元数据，也可能无法从网络还原旧版本。请恢复匹配的原始文件。仓库内沿海素材和已生成的国家边界依赖仓库版本。

更新快照时请单独获取候选输入，在临时目录核对许可、版本、字段和变化范围，再同步修改对应 URL、sizeBytes、sha256 和数据集版本，复核受影响的输出。禁止仅为通过校验而自动接受当前下载内容。各 registry 写入操作按顺序执行，避免并行更新同一文件。

## 近实时风场与洋流快照

`atlas-data/scripts/refresh_ocean_weather.py` 直接读取 NOAA CoastWatch ERDDAP 的最新时间片并生成两条可叠加流线数据集（`ocean-wind-streamlines.geojson` / `ocean-current-streamlines.geojson`）：

- 风场：Metop-C ASCAT 合并海面 10 m 风（3 天合成，仅海洋，`erdQCwindproducts3day`）。
- 洋流：Near Real Time Geostrophic Currents（高度计 + 平均动力地形地转分量，覆盖约 ±64.7°，`miamicurrents`）。

该脚本按“最新快照”设计，下载 URL 随时间轴变化，因此不经过 `sources.lock.json` 固定哈希；原始 NetCDF 只留在被忽略的 `atlas-data/.cache/ocean-weather/`，提交的是生成后的 GeoJSON、registry 与 `DATA_AUDIT.md`。刷新后运行：

```powershell
python atlas-data/scripts/refresh_ocean_weather.py
node atlas-data/scripts/build_map_atlas_catalog.mjs
```

流线生成逻辑在 `atlas-data/scripts/lib/streamlines.py`（确定性播种、NaN 缺测、反经线切分、风速分档），单元测试使用合成向量场，不访问网络。两图层仅作近实时空间格局概览，不是天气预报、航海或工程选址依据。

### 多分辨率向量场栅格（Windy 风格）

`atlas-data/scripts/build_vector_fields.py` 生成 `atlas-data/datasets/global-layers/vector-fields/` 下的 `atlas-vector-field-v1` RGBA PNG 与 `manifest.json`（含全球 + 中国海 / 北海 / 波斯湾区域加密网格，支持 `wind-gfs`、`wind-ascat` 与 `currents`）。该目录采用自定义 `manifest.json` 契约而非 GeoJSON/Raster 注册表条目，由 `scripts/verify-release.mjs` 校验清单结构及 PNG 文件完整性。当上游源数据未更新时，脚本跳过改写 `generatedAt`，避免空提交。

## 投影

`atlas-engine/src/engine/browser/projections.json` 中 rasterVariant 为 true 的投影生成独立栅格，默认图像使用 Mercator。新增变体需在 Python 的 projection_y、projection_lat 和 JS 主线程、Worker 中注册匹配公式，验证四角图像定位适用性，再运行跨语言单测。非圆柱投影不可直接复用此重采样逻辑。
