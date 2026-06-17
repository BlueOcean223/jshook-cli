export function normalizeToolName(name: string): string {
  return name.trim();
}

export function validateToolNameArray(args: Record<string, unknown>): {
  names: string[];
  error?: string;
} {
  let raw = args.names;

  // Accept stringified JSON arrays because some clients serialize arrays as strings.
  if (typeof raw === 'string' && raw.trim().startsWith('[')) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        raw = parsed;
      }
    } catch {
      // Malformed input falls through to the array check below.
    }
  }

  if (!Array.isArray(raw)) {
    return { names: [], error: 'names must be an array' };
  }

  const names: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string' || item.trim().length === 0) {
      return { names: [], error: 'invalid tool name: expected non-empty string' };
    }
    names.push(normalizeToolName(item));
  }

  return { names };
}
