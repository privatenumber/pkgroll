import type { SrcDistPairInput } from '../../types';

export type PackageType = 'module' | 'commonjs';

export type ObjectPath = (string | number)[];

type SourcePackageJson = {
	type: 'package.json';
	path: ObjectPath;
};
export type OutputSource = 'cli' | SourcePackageJson;

export type Format = 'module' | 'commonjs' | 'types' | 'json';

type Output<T extends OutputSource> = {
	source: T;
	outputPath: string;
	format: Format;
};

export type BinaryOutput = Output<OutputSource> & {
	type: 'binary';
	// Hashbang line read from the entry source file at discovery time. Used by
	// patch-binary to prepend the same hashbang on the output. Absent when the
	// source has none; patch-binary falls back to `#!/usr/bin/env node`.
	hashbang?: string;
};

export type PackageMapType = 'exports' | 'imports';

export type PackageMapOutput = Output<SourcePackageJson> & {
	type: PackageMapType;
	conditions: string[];
};

export type LegacyOutput = Output<OutputSource> & {
	type: 'legacy';
};

export type BuildOutput = BinaryOutput | PackageMapOutput | LegacyOutput;

export type EntryPointValid<T extends BuildOutput = BuildOutput> = {
	sourcePath: string;
	srcExtension: string;
	distExtension: string;
	srcdist: SrcDistPairInput;
	exportEntry: T;
	inputNames?: string[];
	// Output named `*.bundled.js` (or .mjs/.cjs): bundle this entry on its own
	// so shared modules are inlined instead of emitted as a shared chunk
	bundled?: boolean;
};

export type EntryPointError<T extends BuildOutput = BuildOutput> = {
	error: string;
	exportEntry: T;
};

export type EntryPoint<T extends BuildOutput = BuildOutput> =	| EntryPointValid<T>
	| EntryPointError<T>;
