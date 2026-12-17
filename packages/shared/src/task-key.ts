const PROJECT_KEY_REGEX = /^[A-Z][A-Z0-9]{1,9}$/;
const SINGLE_TASK_KEY_REGEX = /^([A-Z][A-Z0-9]{1,9})-(\d{1,7})$/;
const GLOBAL_TASK_KEY_REGEX = /\b([A-Z][A-Z0-9]{1,9})-(\d{1,7})\b/g;

export interface ParsedTaskKey {
  projectKey: string;
  number: number;
  normalized: string;
}

export function isValidProjectKey(key: string): boolean {
  return PROJECT_KEY_REGEX.test(key);
}

export function parseTaskKey(input: string): ParsedTaskKey | null {
  const match = SINGLE_TASK_KEY_REGEX.exec(input.trim().toUpperCase());
  if (!match) return null;
  const projectKey = match[1];
  const rawNumber = match[2];
  if (!projectKey || !rawNumber) return null;
  const number = Number.parseInt(rawNumber, 10);
  if (!Number.isSafeInteger(number) || number < 1) return null;
  return {
    projectKey,
    number,
    normalized: `${projectKey}-${number}`,
  };
}

/**
 * Extracts unique human-readable task keys (e.g. PO-42) from branch names, PR titles, or commit messages.
 */
export function extractTaskKeys(
  text: string,
  restrictToProjectKey?: string,
): ParsedTaskKey[] {
  const upper = text.toUpperCase();
  const targetPrefix = restrictToProjectKey?.toUpperCase();
  const seen = new Set<string>();
  const results: ParsedTaskKey[] = [];

  for (const match of upper.matchAll(GLOBAL_TASK_KEY_REGEX)) {
    const projectKey = match[1];
    const rawNumber = match[2];
    if (!projectKey || !rawNumber) continue;
    if (targetPrefix && projectKey !== targetPrefix) continue;
    const number = Number.parseInt(rawNumber, 10);
    if (!Number.isSafeInteger(number) || number < 1) continue;
    const normalized = `${projectKey}-${number}`;
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    results.push({ projectKey, number, normalized });
  }

  return results;
}

export function deriveProjectKey(name: string): string {
  const words = name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  let candidate = '';
  if (words.length >= 2) {
    candidate = words
      .map((w) => w[0] ?? '')
      .join('')
      .slice(0, 4);
  } else if (words.length === 1) {
    candidate = (words[0] ?? '').slice(0, 4);
  }

  candidate = candidate.replace(/^[^A-Z]+/, '');
  if (candidate.length < 2) {
    candidate = `P${candidate}1`.slice(0, 3);
  }
  return candidate.slice(0, 10);
}

export function slugify(input: string): string {
  const base = input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return base || 'item';
}
