import fs from 'node:fs';
import Ajv2020 from 'ajv/dist/2020.js';

export function readJsonFile(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
  return JSON.parse(raw);
}

export function createAjv() {
  return new Ajv2020({ allErrors: true, strict: false, allowUnionTypes: true });
}

export function pointerToPath(instancePath) {
  if (!instancePath) return '(root)';
  const parts = String(instancePath)
    .split('/')
    .slice(1)
    .map((part) => part.replace(/~1/g, '/').replace(/~0/g, '~'));
  return parts
    .map((part, index) => (/^\d+$/.test(part) ? `[${part}]` : index === 0 ? part : `.${part}`))
    .join('');
}

export function ajvErrorsToItems(ajvErrors, code) {
  return (ajvErrors || []).map((err) => {
    const where = pointerToPath(err.instancePath || '');
    const detail = err.message || 'invalid value';
    const missing = err.params && err.params.missingProperty ? ` (missing: ${err.params.missingProperty})` : '';
    const extra = err.params && err.params.additionalProperty ? ` (unexpected: ${err.params.additionalProperty})` : '';
    return {
      code,
      path: where,
      message: `${detail}${missing}${extra}`,
    };
  });
}
