import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { loadRegistry } from '../../atlas-engine/src/data/registry.mjs';
import { DATA_ROOT } from '../../atlas-engine/src/paths.mjs';

const cell = value => String(value).replaceAll('|', '\\|').replace(/\s+/g, ' ').trim();

function inspect(relative) {
  const root = fs.realpathSync(path.join(DATA_ROOT, 'datasets'));
  const file = fs.realpathSync(path.resolve(DATA_ROOT, '..', relative));
  if (!file.startsWith(root + path.sep)) throw new Error('Outside datasets directory: ' + relative);
  const bytes = fs.readFileSync(file);
  return { size: bytes.length, sha: createHash('sha256').update(bytes).digest('hex') };
}

export function auditDatasets() {
  const result = loadRegistry();
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  const datasets = result.registry.datasets;
  if (!datasets.length) throw new Error('Dataset registry is empty');
  const rows = [];
  let variants = 0;
  const toAuditLink = (repoRel) => repoRel.startsWith('atlas-data/') ? repoRel.slice('atlas-data/'.length) : '../' + repoRel;
  for (const d of datasets) {
    const { size, sha } = inspect(d.path);
    if (size !== d.sizeBytes) throw new Error('Dataset size mismatch: ' + d.id);
    if (d.checksum?.algorithm !== 'sha256' || sha !== d.checksum.value) {
      throw new Error('Dataset SHA-256 mismatch: ' + d.id);
    }
    const { source, license } = d;
    if (license.redistributable !== true || !license.attribution?.trim() ||
        !source.url?.trim() || !license.name?.trim() || !license.url?.trim()) {
      throw new Error('Incomplete source, attribution or redistribution flag: ' + d.id);
    }
    rows.push('## ' + d.id, '',
      '- [' + cell(d.title) + '](' + toAuditLink(d.path) + ') · ' + d.format + ' · ' + cell(d.version),
      '- [' + cell(source.publisher) + '](' + source.url + ') · [' + cell(license.name) + '](' + license.url + ')',
      '- 署名　' + cell(license.attribution),
      '- ' + size + ' B · SHA-256 `' + sha + '`');
    for (const [projection, file] of Object.entries(d.projectionVariants || {})) {
      const variant = inspect(file);
      rows.push('- [' + projection + '](' + toAuditLink(file) + ') · ' + variant.size + ' B · SHA-256 `' + variant.sha + '`');
      variants++;
    }
    for (const caveat of d.caveats || []) rows.push('- ' + cell(caveat));
    rows.push('');
  }
  const markdown = [
    '# Map Atlas 数据审计', '',
    '由 `node atlas-data/scripts/build_map_atlas_catalog.mjs` 根据 [数据注册表](registry.json) 生成。使用 `--check` 检查目录和报告是否与源文件一致。', '',
    '共 ' + datasets.length + ' 个登记文件，大小和 SHA-256 均匹配注册表。另记录 ' + variants + ' 个投影变体的大小和摘要，用于发现文件变化。', '',
    '注册表对所有条目均标记允许再分发。程序检查来源、许可与署名字段是否齐全，未独立复核授权范围。', '',
    ...rows,
  ].join('\n');
  return { datasets, markdown };
}
