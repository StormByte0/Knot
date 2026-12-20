// Pure client-side validation mirroring server header/path rules.

export function validatePassageName(
  raw: string,
  existingNames?: ReadonlySet<string>,
): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return 'Passage name is required';
  if (trimmed !== raw) return 'Name cannot start or end with whitespace';
  if (/::/.test(trimmed) || /[[\]{}]/.test(trimmed)) {
    return "Name cannot contain '::', '[', ']', '{' or '}'";
  }
  if (/[\r\n]/.test(trimmed)) return 'Name cannot contain line breaks';
  if (existingNames?.has(trimmed)) {
    return `A passage named '${trimmed}' already exists`;
  }
  return null;
}

export function validateTag(raw: string): string | null {
  const tag = raw.trim();
  if (!tag) return 'Tag cannot be empty';
  if (/\s/.test(tag)) return 'Tags cannot contain whitespace';
  if (/[[\]{}]/.test(tag)) return "Tags cannot contain '[', ']', '{' or '}'";
  return null;
}

export function validateGroupName(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return 'Group name is required';
  if (/[[\]{}]/.test(trimmed)) return "Group name cannot contain '[', ']', '{' or '}'";
  return null;
}

export function validateRelativeTweePath(raw: string): string | null {
  const rel = raw.trim().replace(/\\/g, '/');
  if (!rel) return 'File name is required';
  if (rel.startsWith('/') || /^[A-Za-z]:/.test(rel)) {
    return 'Path must be relative to the source directory';
  }
  if (rel.includes('..')) return 'Path cannot contain ".."';
  if (!/^[A-Za-z0-9_\-./ ]+$/.test(rel)) {
    return 'Use letters, digits, "-", "_", "/", spaces and "." only';
  }
  if (!/\.(twee|tw)$/i.test(rel)) {
    return "File must end in '.twee' or '.tw'";
  }
  return null;
}
