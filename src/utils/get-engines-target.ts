type Version = [number, number, number];

const compareVersions = (a: Version, b: Version) => (
	a[0] - b[0] || a[1] - b[1] || a[2] - b[2]
);

/**
 * Parse a single comparator (eg. `>=18.2`, `^20`, `18.x`) into the lowest
 * version it allows. Returns undefined for upper bounds (`<21`), wildcards
 * (`*`) and anything unparseable.
 */
const numericPart = (part: string | undefined) => (
	part && /^\d+$/.test(part) ? Number(part) : 0
);

const hasNumericPart = (part: string | undefined) => Boolean(part && /^\d+$/.test(part));

// `>18` means >=19.0.0, `>18.2` means >=18.3.0, `>18.2.1` means >=18.2.2
const bumpVersion = (
	version: Version,
	minor: string | undefined,
	patch: string | undefined,
): Version => {
	if (hasNumericPart(patch)) {
		return [version[0], version[1], version[2] + 1];
	}
	if (hasNumericPart(minor)) {
		return [version[0], version[1] + 1, 0];
	}
	return [version[0] + 1, 0, 0];
};

const parseLowerBound = (comparator: string): Version | undefined => {
	const match = comparator.match(/^(>=|<=|[><=^~])?v?(\d+)(?:\.(\d+|[xX*]))?(?:\.(\d+|[xX*]))?(?:-[0-9A-Za-z.-]+)?$/);
	if (!match) {
		return undefined;
	}

	const [, operator, major, minor, patch] = match;
	if (operator === '<' || operator === '<=') {
		return undefined;
	}

	const version: Version = [
		Number(major),
		numericPart(minor),
		numericPart(patch),
	];

	return operator === '>' ? bumpVersion(version, minor, patch) : version;
};

/**
 * Infer an esbuild target (eg. `node18.0.0`) from a `package.json#engines.node`
 * semver range by taking the lowest version the range allows:
 * - `>=18` -> `node18.0.0`
 * - `^18.2.0 || >=20` -> `node18.2.0`
 * - `>=16 <21` -> `node16.0.0`
 *
 * Returns undefined when the range has no lower bound (eg. `*`) or can't be
 * parsed, so callers can fall back to another default.
 */
const parseAlternative = (alternative: string): Version | undefined => {
	const trimmed = alternative.trim();
	if (!trimmed) {
		return undefined;
	}

	// Hyphen range: `18.2 - 20` allows anything from 18.2.0 up
	const hyphenRange = trimmed.match(/^v?(\d+(?:\.\d+){0,2})\s+-\s+v?\d+(?:\.\d+){0,2}$/);
	const comparators = hyphenRange
		? [hyphenRange[1]]
		: trimmed
			// Allow a space between the operator and the version (`>= 18`)
			.replaceAll(/(>=|<=|[><=^~])\s+/g, '$1')
			.split(/\s+/);

	let lowerBound: Version | undefined;
	for (const comparator of comparators) {
		if (comparator === '*' || comparator === 'x' || comparator === 'X') {
			// No lower bound in this alternative, so the range as a whole
			// doesn't imply a minimum version
			return undefined;
		}
		const parsed = parseLowerBound(comparator);
		if (parsed && (!lowerBound || compareVersions(parsed, lowerBound) > 0)) {
			lowerBound = parsed;
		}
	}
	return lowerBound;
};

export const getEnginesTarget = (
	enginesNode: string | undefined,
): string | undefined => {
	if (!enginesNode) {
		return undefined;
	}

	let lowest: Version | undefined;
	for (const alternative of enginesNode.split('||')) {
		const lowerBound = parseAlternative(alternative);
		if (!lowerBound) {
			return undefined;
		}
		if (!lowest || compareVersions(lowerBound, lowest) < 0) {
			lowest = lowerBound;
		}
	}
	return lowest ? `node${lowest.join('.')}` : undefined;
};
