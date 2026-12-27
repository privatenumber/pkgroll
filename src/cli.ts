import fs from 'node:fs';
import path from 'node:path';
import { cli } from 'cleye';
import { rollup, watch, type RollupBuild } from 'rollup';
import { onExit } from 'signal-exit';
import ownPackageJson from '../package.json' with { type: 'json' };
import { readPackage } from './utils/read-package.ts';
import { parseCliInputFlag } from './utils/get-build-entry-points/cli-input.ts';
import { getAliases } from './utils/parse-package-json/get-aliases.ts';
import { normalizePath } from './utils/normalize-path.ts';
import { getBuildEntryPoints } from './utils/get-build-entry-points/index.ts';
import { getRollupConfigs } from './rollup/get-rollup-configs.ts';
import { getTsconfig } from './utils/get-tsconfig.ts';
import { log, formatPath } from './utils/log.ts';
import { getOutputSizes, printOutputSizes } from './utils/output-sizes.ts';
import { assertSafeCleanDestinations, cleanDist } from './utils/clean-dist.ts';
import { prettyPath } from './utils/property-needs-quotes.ts';
import type { EntryPointValid } from './utils/get-build-entry-points/types.ts';
import type { SrcDistPairInput } from './types.ts';
import { entrySymbol, type OutputWithOptions } from './rollup/types.ts';
import { filterUnnecessaryOutputs } from './rollup/plugins/filter-unnecessary-outputs.ts';

const { stringify } = JSON;

const keyValue = (flagValue: string) => {
	const [key, value] = flagValue.split('=', 2);
	return {
		key,
		value,
	};
};

const argv = cli({
	name: 'pkgroll',

	version: ownPackageJson.version,

	flags: {
		input: {
			type: [parseCliInputFlag],
			alias: 'i',
			description: 'Dist paths for source files to bundle (Only use if you cannot use package.json entries)',
		},
		src: {
			type: String,
			description: 'Source directory (Deprecated, use `srcdist` instead)',
			default: './src',
		},
		dist: {
			type: String,
			description: 'Distribution directory (Deprecated, use `srcdist` instead)',
			default: './dist',
		},
		srcdist: {
			type: [String],
			description: 'Source and distribution folder pairs (eg. default `src:dist`)',
		},
		minify: {
			type: Boolean,
			description: 'Minify output',
			alias: 'm',
			default: false,
		},
		size: {
			type: Boolean,
			description: 'Show raw and gzipped sizes of emitted files in bytes',
			default: false,
		},
		target: {
			type: [String],
			default: [`node${process.versions.node}`],
			description: 'Environments to support. `target` in tsconfig.json is automatically added. Defaults to the current Node.js version.',
			alias: 't',
		},
		tsconfig: {
			type: String,
			description: 'Custom tsconfig.json file path',
			alias: 'p',
		},
		watch: {
			type: Boolean,
			description: 'Watch mode',
			alias: 'w',
			default: false,
		},
		env: {
			type: [keyValue],
			description: 'Compile-time environment variables (eg. --env.NODE_ENV=production)',
		},
		define: {
			type: [keyValue],
			description: 'Targeted strings to replace (eg. --define.process.env.NODE_ENV=\'production\')',
		},

		// TODO: rename to conditions and -C flag like Node.js
		exportCondition: {
			type: [String],
			description: 'Export conditions for resolving dependency export and import maps (eg. --export-condition=node)',
		},
		sourcemap: {
			type: (flagValue: string) => {
				if (flagValue === '') {
					return true;
				}
				if (flagValue === 'inline') {
					return flagValue;
				}

				throw new Error(`Invalid sourcemap option ${stringify(flagValue)}`);
			},
			description: 'Sourcemap generation. Provide `inline` option for inline sourcemap (eg. --sourcemap, --sourcemap=inline)',
		},
		packagejson: {
			type: [String],
			description: 'Filter package.json entry points by glob pattern on output path (eg. --packagejson=\'*.d.ts\'). Use --packagejson=false to skip all.',
		},
		cleanDist: {
			type: Boolean,
			description: 'Clean dist before bundling',
			default: false,
		},
		license: {
			type: (flagValue: string) => {
				if (flagValue === '') {
					return true;
				}
				return flagValue;
			},
			description: 'Generate licenses for bundled dependencies. Optionally specify output path (eg. --license, --license=NOTICES.txt)',
		},
	},

	help: {
		description: 'Minimalistic package bundler',
		render: (nodes, renderers) => {
			renderers.flagOperator = flagData => (
				(flagData.name === 'env')
					? '.key='
					: ' '
			);

			return renderers.render(nodes);
		},
	},
});

const cwd = process.cwd();

const srcDistPairs: SrcDistPairInput[] = [];

if (argv.flags.srcdist.length > 0) {
	for (const srcDist of argv.flags.srcdist) {
		const [src, dist] = srcDist.split(':', 2);
		if (!src || !dist) {
			throw new Error(`Invalid src:dist pair ${stringify(srcDist)}. Expected format: src:dist`);
		}

		srcDistPairs.push({
			src: normalizePath(src, true),
			srcResolved: normalizePath(fs.realpathSync.native(src), true),
			dist: normalizePath(dist, true),
		});
	}
} else {
	srcDistPairs.push({
		src: normalizePath(argv.flags.src, true),
		srcResolved: normalizePath(fs.realpathSync.native(argv.flags.src), true),
		dist: normalizePath(argv.flags.dist, true),
	});
}

const tsconfig = getTsconfig(argv.flags.tsconfig);
const tsconfigTarget = tsconfig?.config.compilerOptions?.target;
if (tsconfigTarget) {
	argv.flags.target.push(tsconfigTarget);
}

const generateRollupConfigs = async () => {
	const { packageJson } = await readPackage(cwd);
	const packageJsonFilters = argv.flags.packagejson.length > 0
		? argv.flags.packagejson
		: undefined;
	const buildEntryPoints = await getBuildEntryPoints(
		srcDistPairs,
		packageJson,
		argv.flags.input,
		packageJsonFilters,
	);

	for (const entryPoint of buildEntryPoints) {
		if ('error' in entryPoint) {
			const { exportEntry } = entryPoint;
			const sourcePath = typeof exportEntry.source === 'string'
				? exportEntry.source
				: `${exportEntry.source.type}#${prettyPath(exportEntry.source.path)}`;
			console.warn(`Warning (${sourcePath}):`, entryPoint.error);
		}
	}

	const validEntryPoints = buildEntryPoints.filter((entry): entry is EntryPointValid => !('error' in entry));
	if (validEntryPoints.length === 0) {
		throw new Error('No entry points found');
	}

	return getRollupConfigs(
		srcDistPairs,
		validEntryPoints,
		argv.flags,
		getAliases(packageJson, cwd),
		packageJson,
		tsconfig,
	);
};

const writeOutputs = async (build: RollupBuild, outputs: OutputWithOptions[]) => {
	const sizes = await Promise.all(outputs.map(async (options) => {
		const { output } = await build.write(options);
		return argv.flags.size ? getOutputSizes(options.dir!, output) : [];
	}));
	return sizes.flat();
};

const exitWithError = (error: unknown) => {
	console.error('Error:', error instanceof Error ? error.message : String(error));
	process.exit(1);
};

(async () => {
	if (argv.flags.cleanDist) {
		assertSafeCleanDestinations(srcDistPairs, cwd);

		/**
		 * Typically, something like this would be implemented as a plugin, so it only
		 * deletes what it needs to but pkgroll runs multiple builds (e.g. d.ts, mjs, etc)
		 * so as a plugin, it won't be aware of the files emitted by other builds
		 */
		await Promise.all(
			srcDistPairs.map(({ dist }) => cleanDist(dist)),
		);
	}

	if (argv.flags.watch) {
		log('Watch initialized');

		let closing = false;
		let watchers: ReturnType<typeof watch>[] = [];
		let debounceTimer: ReturnType<typeof setTimeout> | undefined;

		const startWatchers = async () => {
			const rollupConfigs = await generateRollupConfigs();
			if (closing) {
				return;
			}

			watchers = rollupConfigs.map((rollupConfig) => {
				const watcher = watch(rollupConfig);

				watcher.on('event', async (event) => {
					if (event.code === 'BUNDLE_START') {
						const inputFiles = Array.isArray(event.input)
							? event.input
							: Object.values(event.input!);
						log('Building', ...inputFiles.map(formatPath));
					}

					if (event.code === 'BUNDLE_END') {
						try {
							const sizes = await writeOutputs(event.result, rollupConfig.output);
							printOutputSizes(sizes);

							const inputFiles = Array.isArray(event.input)
								? event.input
								: Object.values(event.input!);
							log('Built', ...inputFiles.map(formatPath));
						} finally {
							await event.result.close();
						}
					}

					if (event.code === 'ERROR') {
						log('Error:', event.error.message);
						await event.result?.close();
					}
				});

				return watcher;
			});
		};

		const closeWatchers = async () => {
			const activeWatchers = watchers;
			watchers = [];
			await Promise.all(activeWatchers.map(watcher => watcher.close()));
		};

		await startWatchers();

		/**
		 * Rollup's watcher only rebuilds with the same config — it can't
		 * pick up new entry points. Using fs.watch to close and restart
		 * matches how Rollup CLI handles config file changes internally.
		 */
		const packageJsonWatcher = fs.watch(path.join(cwd, 'package.json'), () => {
			clearTimeout(debounceTimer);
			debounceTimer = setTimeout(async () => {
				if (closing) {
					return;
				}

				log('package.json changed, restarting...');
				try {
					await closeWatchers();
					if (closing) {
						return;
					}

					await startWatchers();
				} catch (error) {
					log('Error:', (error as Error).message);
				}
			}, 100);
		});

		onExit((exitCode) => {
			if (closing) {
				return true;
			}

			closing = true;
			clearTimeout(debounceTimer);
			packageJsonWatcher.close();
			closeWatchers().then(() => {
				process.exitCode = typeof exitCode === 'number' ? exitCode : 0;
			}).catch(exitWithError);
			return true;
		});
	} else {
		const rollupConfigs = await generateRollupConfigs();
		const sizes = await Promise.all(
			rollupConfigs.map(async (rollupConfig) => {
				const build = await rollup(rollupConfig);

				try {
					for (const outputOption of rollupConfig.output) {
						const inputNames = outputOption[entrySymbol].inputNames!;
						outputOption.plugins = [filterUnnecessaryOutputs(inputNames)];
					}
					return await writeOutputs(build, rollupConfig.output);
				} finally {
					await build.close();
				}
			}),
		);
		printOutputSizes(sizes.flat());
	}
})().catch((error) => {
	exitWithError(error);
});
