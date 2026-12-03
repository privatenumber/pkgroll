import { describe, test, expect } from 'manten';
import { outdent } from 'outdent';
import { createFixture, type FileTree } from 'fs-fixture';
import { pkgroll } from '../../utils.ts';
import { node } from '../../utils/with-node.ts';
import {
	installTypeScript,
	createPackageJson,
	createTsconfigJson,
} from '../../fixtures.ts';

const fixtureDependencyExportsMap = (entryFile: string): FileTree => ({
	'package.json': createPackageJson({
		main: entryFile,
		devDependencies: {
			'dependency-exports-dual': '*',
		},
	}),

	src: {
		'dependency-exports-require.js': outdent`
		console.log(require('dependency-exports-dual'));
		`,

		'dependency-exports-import.js': outdent`
		import esm from 'dependency-exports-dual';

		console.log(esm);
		`,
	},

	'node_modules/dependency-exports-dual': {
		'file.js': outdent`
		module.exports = 'cjs';
		`,
		'file.mjs': outdent`
		export default 'esm';
		`,
		'package.json': createPackageJson({
			name: 'dependency-exports-dual',
			exports: {
				require: './file.js',
				import: './file.mjs',
			},
		}),
	},
});

const fixtureDependencyImportsMap: FileTree = {
	'package.json': createPackageJson({
		main: './dist/dependency-imports-map.js',
		devDependencies: {
			'dependency-imports-map': '*',
		},
	}),

	'src/dependency-imports-map.js': outdent`
	import value from 'dependency-imports-map';
	console.log(value);
	`,

	'node_modules/dependency-imports-map': {
		'default.js': outdent`
		module.exports = 'default';
		`,
		'index.js': outdent`
		console.log(require('#conditional'));
		`,
		'node.js': outdent`
		module.exports = 'node';
		`,
		'package.json': createPackageJson({
			name: 'dependency-exports-dual',
			imports: {
				'#conditional': {
					node: './node.js',
					default: './default.js',
				},
			},
		}),
	},
};

export const dependencies = () => describe('dependencies', () => {
	test('externalize dependencies', async () => {
		await using fixture = await createFixture({
			'src/dependency-external.js': `
			/**
			 * Should be imported with a package.json
			 * with "@org/name" in the "dependency" field
			 */
			import someValue from '@org/name/path';

			console.log(someValue);
			`,

			'package.json': createPackageJson({
				main: './dist/dependency-external.js',
				dependencies: {
					'@org/name': '*',
				},
			}),
		});

		const pkgrollProcess = await pkgroll([], {
			cwd: fixture.path,
		});

		expect(pkgrollProcess.stderr).toBe('');

		const content = await fixture.readFile('dist/dependency-external.js', 'utf8');
		expect(content).toMatch('require(\'@org/name/path\')');
	});

	test('externalize types', async () => {
		await using fixture = await createFixture({
			'package.json': createPackageJson({
				types: 'dist/index.d.ts',
				dependencies: {
					'@types/pkg': '*',
					'@types/square-icons__react': '*',
				},
			}),
			'node_modules/@types': {
				'pkg/index.d.ts': 'export type typeA = {}',
				'square-icons__react/index.d.ts': 'export type typeB = {}',
			},
			'src/index.d.ts': `
			import type { typeA } from 'pkg';
			import type { typeB } from '@square-icons/react';
			export const a: typeA;
			export const b: typeB;
			`,

			...installTypeScript(),
		});

		const pkgrollProcess = await pkgroll([], {
			cwd: fixture.path,
		});
		expect(pkgrollProcess.stderr).toBe('');

		const content = await fixture.readFile('dist/index.d.ts', 'utf8');
		expect(content).toMatch('from \'pkg\'');
		expect(content).toMatch('from \'@square-icons/react\'');
	});

	test('bundle in types if only in devDependency', async () => {
		await using fixture = await createFixture({
			'package.json': createPackageJson({
				types: 'dist/index.d.ts',
				devDependencies: {
					'@types/react': '*',
				},
			}),
			'node_modules/@types/react': {
				'index.d.ts': 'declare const A: { b: number }; export { A }',
			},
			'src/index.d.ts': 'export { A } from "react"',
			...installTypeScript(),
		});

		const pkgrollProcess = await pkgroll([], {
			cwd: fixture.path,
		});
		expect(pkgrollProcess.stderr).toBe('');

		const content = await fixture.readFile('dist/index.d.ts', 'utf8');
		expect(content).toBe('declare const A: { b: number };\n\nexport { A };\n');
	});

	test('externalize dependency & type despite devDependency type', async () => {
		await using fixture = await createFixture({
			'package.json': createPackageJson({
				main: 'dist/index.js',
				types: 'dist/index.d.ts',
				dependencies: {
					react: '*',
				},
				devDependencies: {
					'@types/react': '*',
				},
			}),
			node_modules: {
				'@types/react': {
					'index.d.ts': 'declare const A: { b: number }; export { A }',
				},
				react: {
					'index.js': 'export const A = {}',
				},
			},
			'src/index.ts': 'export { A } from "react"',
			...installTypeScript(),
		});

		const pkgrollProcess = await pkgroll([], {
			cwd: fixture.path,
		});
		expect(pkgrollProcess.stderr).toMatch(/^Recommendation: "@types\/react" is bundled \(devDependencies\) but "react" is externalized\. Place "@types\/react" in dependencies\/peerDependencies as well so users don't have missing types\./);

		const contentJs = await fixture.readFile('dist/index.js', 'utf8');
		expect(contentJs).toMatch('require(\'react\')');

		// Types externalized despite @types/react being a devDependency
		const contentTypes = await fixture.readFile('dist/index.d.ts', 'utf8');
		expect(contentTypes).toBe('export { A } from \'react\';\n');
	});

	test('no type recommendation when types are not compiled', async () => {
		await using fixture = await createFixture({
			'package.json': createPackageJson({
				bin: 'dist/index.js',
				dependencies: {
					react: '*',
				},
				devDependencies: {
					'@types/react': '*',
				},
			}),
			node_modules: {
				'@types/react': {
					'index.d.ts': 'declare const A: { b: number }; export { A }',
				},
				react: {
					'index.js': 'export const A = {}',
				},
			},
			'src/index.ts': 'export { A } from "react"',
			...installTypeScript(),
		});

		const pkgrollProcess = await pkgroll([], {
			cwd: fixture.path,
		});

		expect(pkgrollProcess.stderr).toBe('');
	});

	test('dual package - require', async () => {
		await using fixture = await createFixture(
			fixtureDependencyExportsMap('./dist/dependency-exports-require.js'),
		);

		const pkgrollProcess = await pkgroll([], {
			cwd: fixture.path,
		});

		expect(pkgrollProcess.stderr).toBe('');

		const content = await fixture.readFile('dist/dependency-exports-require.js', 'utf8');
		expect(content).toMatch('cjs');
	});

	test('dual package - import', async () => {
		await using fixture = await createFixture(
			fixtureDependencyExportsMap('./dist/dependency-exports-import.js'),
		);

		const pkgrollProcess = await pkgroll([], {
			cwd: fixture.path,
		});

		expect(pkgrollProcess.stderr).toBe('');

		const content = await fixture.readFile('dist/dependency-exports-import.js', 'utf8');
		expect(content).toMatch('esm');
	});

	test('imports map - default', async () => {
		await using fixture = await createFixture(fixtureDependencyImportsMap);

		const pkgrollProcess = await pkgroll([], {
			cwd: fixture.path,
		});

		expect(pkgrollProcess.stderr).toBe('');

		const content = await fixture.readFile('dist/dependency-imports-map.js', 'utf8');
		expect(content).toMatch('default');
	});

	test('imports map - node', async () => {
		await using fixture = await createFixture(fixtureDependencyImportsMap);
		const pkgrollProcess = await pkgroll(['--export-condition=node'], {
			cwd: fixture.path,
		});

		expect(pkgrollProcess.stderr).toBe('');

		const content = await fixture.readFile('dist/dependency-imports-map.js', 'utf8');
		expect(content).toMatch('node');
	});

	for (const [flags, expected] of [
		[[], 'node'],
		[['--export-condition=browser'], 'browser'],
	] as const) {
		test(`NodeNext dependencies resolve to ${expected} in JavaScript and declarations`, async () => {
			await using fixture = await createFixture({
				'package.json': createPackageJson({
					type: 'module',
					main: './dist/index.js',
					types: './dist/index.d.ts',
					devDependencies: {
						'conditional-dependency': '*',
					},
				}),
				'tsconfig.json': createTsconfigJson({
					compilerOptions: {
						module: 'NodeNext',
					},
				}),
				'src/index.ts': outdent`
					import { platform } from 'conditional-dependency';
					export const bundled = platform;
				`,
				'node_modules/conditional-dependency': {
					'package.json': createPackageJson({
						name: 'conditional-dependency',
						type: 'module',
						exports: {
							node: {
								types: './node.d.ts',
								default: './node.js',
							},
							browser: {
								types: './browser.d.ts',
								default: './browser.js',
							},
							default: {
								types: './default.d.ts',
								default: './default.js',
							},
						},
					}),
					'browser.js': 'export const platform = "browser";',
					'browser.d.ts': 'export declare const platform: "browser";',
					'node.js': 'export const platform = "node";',
					'node.d.ts': 'export declare const platform: "node";',
					'default.js': 'export const platform = "default";',
					'default.d.ts': 'export declare const platform: "default";',
				},
				...installTypeScript(),
			});

			const result = await pkgroll([...flags], { cwd: fixture.path });
			expect(result.stderr).toBe('');

			const { stdout } = await node([
				'--input-type=module',
				'--eval',
				'import { bundled } from "./dist/index.js"; console.log(bundled)',
			], { cwd: fixture.path });
			expect(stdout).toBe(expected);

			const types = await fixture.readFile('dist/index.d.ts', 'utf8');
			expect(types).toMatch(`declare const bundled: "${expected}";`);
		});
	}

	test('should not resolve .js to .ts in externalized dependency', async () => {
		await using fixture = await createFixture({
			'package.json': createPackageJson({
				main: './dist/index.mjs',
				dependencies: {
					dep: '*',
				},
			}),
			'src/index.ts': 'import "dep/file.js";',
			'node_modules/dep/file.js': 'module.exports.foo = function() {};',
		});

		const pkgrollProcess = await pkgroll([], {
			cwd: fixture.path,
		});

		expect(pkgrollProcess.stderr).toBe('');

		const content = await fixture.readFile('dist/index.mjs', 'utf8');

		// Should import from .js, not .ts
		expect(content).toMatch("import 'dep/file.js'");
		expect(content).not.toMatch('file.ts');
	});
});
