export type Ui5Flags = {
  ui5: boolean;
  threeD: boolean;
  learn: boolean;
  lib: boolean;
  preflight: boolean;
  verify: boolean;
  progress: boolean;
  exportBom: boolean;
};

const SUBS = [
  ['threeD', 'ui5-3d', '3d'],
  ['learn', 'ui5-learn', 'learn'],
  ['lib', 'ui5-lib', 'lib'],
  ['preflight', 'ui5-preflight', 'preflight'],
  ['verify', 'ui5-verify', 'verify'],
  ['progress', 'ui5-progress', 'progress'],
  ['exportBom', 'ui5-export', 'export'],
] as const;

export function metaOn(name: string, doc: Document = document): boolean {
  const meta = doc.querySelector(`meta[name="${name}"]`);
  const raw = (meta?.getAttribute('content') || '').trim().toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'yes' || raw === 'on';
}

function listed(value: string | null): Set<string> {
  return new Set((value || '').split(',').map((part) => part.trim().toLowerCase()).filter(Boolean));
}

export function readFlags(doc: Document = document, search: string = location.search): Ui5Flags {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const uiQuery = params.get('ui');
  const blocked = uiQuery === '0' || uiQuery === '1' || uiQuery === 'off' || uiQuery === '2' || uiQuery === '3' || uiQuery === '4';
  const ui5 = !blocked && (uiQuery === '5' || doc.documentElement.dataset.ui === '5' || metaOn('ui5', doc));
  const enable = listed(params.get('ui5x'));
  const disable = listed(params.get('ui5off'));
  const flags: Ui5Flags = {
    ui5,
    threeD: false,
    learn: false,
    lib: false,
    preflight: false,
    verify: false,
    progress: false,
    exportBom: false,
  };
  for (const [key, meta, query] of SUBS) {
    if (!ui5 || disable.has(query)) flags[key] = false;
    else if (enable.has(query)) flags[key] = true;
    else flags[key] = metaOn(meta, doc);
  }
  return flags;
}

export const flags: Ui5Flags = readFlags();
