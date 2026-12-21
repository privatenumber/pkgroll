import path from 'node:path';
import { describe, test, expect } from 'manten';
import { createFixture } from 'fs-fixture';
import { pkgroll } from '../../utils.ts';
import { packageFixture, createPackageJson, createTsconfigJson } from '../../fixtures.ts';

export const target = () => describe('target', () => {
	test('transformation', async () => {
		await using fixture = await createFixture({
			...packageFixture(),
			'package.json': createPackageJson({
				main: './dist/target.js',
			}),
		});

		const pkgrollProcess = await pkgroll(['--target', 'es2015'], {
			cwd: fixture.path,
		});

		expect(pkgrollProcess.stderr).toBe('');

		const content = await fixture.readFile('dist/target.js', 'utf8');
		expect(content).toMatch('Math.pow');
	});

	describe('engines', () => {
		const enginesFixture = (node: string) => createFixture({
			'package.json': createPackageJson({
				main: './dist/index.js',
				engines: { node },
			}),
			src: {
				'index.ts': [
					"import fs from 'node:fs';",
					'export const read = fs.readFileSync;',
					'export const maybe = (x: any) => x?.y;',
				].join('\n'),
			},
		});

		test('infers target from engines.node', async () => {
			await using fixture = await enginesFixture('>=12.19');

			const pkgrollProcess = await pkgroll([], {
				cwd: fixture.path,
			});

			expect(pkgrollProcess.stderr).toBe('');

			const content = await fixture.readFile('dist/index.js', 'utf8');
			expect(content).not.toMatch('node:');
			expect(content).not.toMatch('?.');
		});

		test('explicit --target overrides engines.node', async () => {
			await using fixture = await enginesFixture('>=12.19');

			const pkgrollProcess = await pkgroll(['--target', 'node20'], {
				cwd: fixture.path,
			});

			expect(pkgrollProcess.stderr).toBe('');

			const content = await fixture.readFile('dist/index.js', 'utf8');
			expect(content).toMatch('\'node:fs\'');
			expect(content).toMatch('?.');
		});

		test('uses the lowest version allowed by the range', async () => {
			for (const [range, stripsNodeProtocol] of [
				['>=20.0.0 || >=12.19', true],
				['>=12.19 <21', true],
				['^18.0.0', false],
				['18.x', false],
			] as const) {
				await using fixture = await enginesFixture(range);

				const pkgrollProcess = await pkgroll([], {
					cwd: fixture.path,
				});

				expect(pkgrollProcess.stderr).toBe('');

				const content = await fixture.readFile('dist/index.js', 'utf8');
				if (stripsNodeProtocol) {
					expect(content).not.toMatch('node:');
				} else {
					expect(content).toMatch('\'node:fs\'');
				}
			}
		});
	});

	describe('node protocol', () => {
		test('strips node protocol', async () => {
			await using fixture = await createFixture({
				...packageFixture({ installTypeScript: true }),
				'package.json': createPackageJson({
					main: './dist/utils.js',
					module: './dist/utils.mjs',
					types: './dist/utils.d.ts',
				}),
				'tsconfig.json': createTsconfigJson({
					compilerOptions: {
						jsx: 'react',
						typeRoots: [
							path.resolve('node_modules/@types'),
						],
					},
				}),
			});

			const pkgrollProcess = await pkgroll(['--target', 'node12.19'], {
				cwd: fixture.path,
			});

			expect(pkgrollProcess.stderr).toBe('');

			expect(await fixture.readFile('dist/utils.js', 'utf8')).not.toMatch('node:');
			expect(await fixture.readFile('dist/utils.mjs', 'utf8')).not.toMatch('node:');

			const content = await fixture.readFile('dist/utils.d.ts', 'utf8');
			expect(content).toMatch('declare function');
			expect(content).not.toMatch('node:');
		});

		test('keeps node protocol', async () => {
			await using fixture = await createFixture({
				...packageFixture({ installTypeScript: true }),
				'package.json': createPackageJson({
					main: './dist/utils.js',
					module: './dist/utils.mjs',
					types: './dist/utils.d.ts',
				}),
				'tsconfig.json': createTsconfigJson({
					compilerOptions: {
						jsx: 'react',
						typeRoots: [
							path.resolve('node_modules/@types'),
						],
					},
				}),
			});

			const pkgrollProcess = await pkgroll(['--target', 'node14.18'], {
				cwd: fixture.path,
			});

			expect(pkgrollProcess.stderr).toBe('');

			expect(await fixture.readFile('dist/utils.js', 'utf8')).toMatch('\'node:fs\'');
			expect(await fixture.readFile('dist/utils.mjs', 'utf8')).toMatch('\'node:fs\'');

			const content = await fixture.readFile('dist/utils.d.ts', 'utf8');
			expect(content).toMatch('\'fs\'');
			expect(content).toMatch('\'node:fs\'');
		});
	});
});
