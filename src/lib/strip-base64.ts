/**
 * Helpers for stripping large base64 `data:` URLs from API list/detail JSON responses
 * and safely restoring them on form saves so stored files are never overwritten.
 */

export const INLINE_FILE_PREFIX = '/api/inline-file';
const DATA_URL_STRIP_THRESHOLD = 512;

export function isLargeDataUrl(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.startsWith('data:') &&
    value.length > DATA_URL_STRIP_THRESHOLD
  );
}

export function isStrippedInlineUrl(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith(INLINE_FILE_PREFIX);
}

function buildInlineUrl(
  baseParams: Record<string, string | number>,
  fieldPath: string
): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(baseParams)) {
    if (v !== undefined && v !== null && String(v) !== '') {
      params.set(k, String(v));
    }
  }
  params.set('field', fieldPath);
  return `${INLINE_FILE_PREFIX}?${params.toString()}`;
}

function stripJsonTree(
  node: any,
  prefix: string,
  baseParams: Record<string, string | number>
): { value: any; changed: boolean } {
  if (isLargeDataUrl(node)) {
    return { value: buildInlineUrl(baseParams, prefix), changed: true };
  }
  if (Array.isArray(node)) {
    let changed = false;
    const next = node.map((el, idx) => {
      const res = stripJsonTree(el, `${prefix}[${idx}]`, baseParams);
      if (res.changed) changed = true;
      return res.value;
    });
    return { value: changed ? next : node, changed };
  }
  if (node && typeof node === 'object') {
    let changed = false;
    const next: Record<string, any> = {};
    for (const [k, v] of Object.entries(node)) {
      const res = stripJsonTree(v, prefix ? `${prefix}.${k}` : k, baseParams);
      if (res.changed) changed = true;
      next[k] = res.value;
    }
    return { value: changed ? next : node, changed };
  }
  return { value: node, changed: false };
}

/**
 * Strips large base64 `data:` URLs from a checklist / shared document record
 * and replaces them with authenticated `/api/inline-file?...` URLs.
 */
export function stripBase64FromDocRecord<T extends Record<string, any>>(
  record: T,
  baseParams: Record<string, string | number>
): T {
  if (!record || typeof record !== 'object') return record;
  let copy: Record<string, any> | null = null;
  const ensureCopy = () => {
    if (!copy) copy = { ...record };
    return copy;
  };

  if (isLargeDataUrl(record.fileUrl)) {
    ensureCopy().fileUrl = buildInlineUrl(baseParams, 'fileUrl');
  }
  if (isLargeDataUrl(record.sharedFileUrl)) {
    ensureCopy().sharedFileUrl = buildInlineUrl(baseParams, 'sharedFileUrl');
  }
  if (typeof record.subItemsJson === 'string' && record.subItemsJson.includes('data:')) {
    try {
      const parsed = JSON.parse(record.subItemsJson);
      const { value, changed } = stripJsonTree(parsed, 'subItems', baseParams);
      if (changed) {
        ensureCopy().subItemsJson = JSON.stringify(value);
      }
    } catch {
      // Leave malformed JSON untouched
    }
  }

  return (copy ? (copy as unknown as T) : record);
}

/**
 * Resolves a dot/bracket path like `subItems.documents[0].fileUrl` on an object.
 */
export function getValueAtFieldPath(root: any, fieldPath: string): any {
  if (!root || !fieldPath) return undefined;
  const tokens: Array<string | number> = [];
  const regex = /([^.[\]]+)|\[(\d+)\]/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(fieldPath)) !== null) {
    if (match[1] !== undefined) tokens.push(match[1]);
    else if (match[2] !== undefined) tokens.push(Number(match[2]));
  }
  let curr = root;
  for (const tok of tokens) {
    if (curr === null || curr === undefined) return undefined;
    curr = curr[tok];
  }
  return curr;
}

function restoreJsonTree(
  incomingNode: any,
  existingRoot: any,
  currentPath: string,
  parentIncomingObj?: any,
  parentExistingArray?: any[]
): { value: any; changed: boolean } {
  if (isStrippedInlineUrl(incomingNode)) {
    // 1. Try field= param from the stripped URL
    let restored: any;
    try {
      const qIdx = incomingNode.indexOf('?');
      if (qIdx !== -1) {
        const params = new URLSearchParams(incomingNode.slice(qIdx + 1));
        const field = params.get('field');
        if (field) {
          restored = getValueAtFieldPath(existingRoot, field);
        }
      }
    } catch {}

    // 2. Try current path directly
    if (!isLargeDataUrl(restored)) {
      restored = getValueAtFieldPath(existingRoot, currentPath);
    }

    // 3. Fallback for shifted arrays (e.g., documents/batches/sheets): match by id or fileName
    if (!isLargeDataUrl(restored) && Array.isArray(parentExistingArray) && parentIncomingObj) {
      const match = parentExistingArray.find(
        (el) =>
          el &&
          typeof el === 'object' &&
          ((parentIncomingObj.id && el.id === parentIncomingObj.id) ||
            (parentIncomingObj.fileName && el.fileName === parentIncomingObj.fileName))
      );
      if (match) {
        const leafKey = currentPath.split('.').pop();
        if (leafKey && isLargeDataUrl(match[leafKey])) {
          restored = match[leafKey];
        }
      }
    }

    if (typeof restored === 'string' && restored.startsWith('data:')) {
      return { value: restored, changed: true };
    }
    // Never persist the stripped placeholder URL if original could not be found
    return { value: null, changed: true };
  }

  if (Array.isArray(incomingNode)) {
    const existingArr = getValueAtFieldPath(existingRoot, currentPath);
    let changed = false;
    const next = incomingNode.map((el, idx) => {
      const res = restoreJsonTree(
        el,
        existingRoot,
        `${currentPath}[${idx}]`,
        el,
        Array.isArray(existingArr) ? existingArr : undefined
      );
      if (res.changed) changed = true;
      return res.value;
    });
    return { value: changed ? next : incomingNode, changed };
  }

  if (incomingNode && typeof incomingNode === 'object') {
    let changed = false;
    const next: Record<string, any> = {};
    for (const [k, v] of Object.entries(incomingNode)) {
      const nextPath = currentPath ? `${currentPath}.${k}` : k;
      const res = restoreJsonTree(v, existingRoot, nextPath, incomingNode, parentExistingArray);
      if (res.changed) changed = true;
      next[k] = res.value;
    }
    return { value: changed ? next : incomingNode, changed };
  }

  return { value: incomingNode, changed: false };
}

/**
 * Restores any `/api/inline-file?...` stripped placeholder URLs in incoming save
 * payloads back to the original stored `data:` URLs from `existingRecord`
 * so saving a form can never overwrite a stored file with a stripped URL.
 */
export function restoreStrippedBase64Updates<T extends Record<string, any>>(
  updates: T,
  existingRecord: { fileUrl?: string | null; subItemsJson?: string | null } | null | undefined
): T {
  if (!updates || typeof updates !== 'object') return updates;
  const next: Record<string, any> = { ...updates };

  if (isStrippedInlineUrl(next.fileUrl)) {
    if (existingRecord?.fileUrl && existingRecord.fileUrl.startsWith('data:')) {
      next.fileUrl = existingRecord.fileUrl;
    } else {
      delete next.fileUrl;
    }
  }

  if (typeof next.subItemsJson === 'string' && next.subItemsJson.includes(INLINE_FILE_PREFIX)) {
    let existingSubItems: any = {};
    if (existingRecord?.subItemsJson) {
      try {
        existingSubItems = JSON.parse(existingRecord.subItemsJson);
      } catch {}
    }
    const existingRoot = {
      fileUrl: existingRecord?.fileUrl,
      subItems: existingSubItems,
    };
    try {
      const parsed = JSON.parse(next.subItemsJson);
      const { value, changed } = restoreJsonTree(parsed, existingRoot, 'subItems');
      if (changed) {
        next.subItemsJson = JSON.stringify(value);
      }
    } catch {
      // Leave unparseable JSON untouched
    }
  }

  return next as T;
}
