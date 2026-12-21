import fs from 'node:fs/promises';
import { describe, test, expect } from 'manten';
import { createFixture } from 'fs-fixture';
import { pkgroll } from '../../utils.ts';
import { createPackageJson } from '../../fixtures.ts';

const sharedSource = 'export const sharedValue = \'shared-\'.repeat(3);';
const entrySource = (name: string) => [
	'import { sharedValue } from \'./shared.ts\';',
	`export const ${name} = sharedValue + '${name}';`,
].join('\n');

export const bundledEntries = () => describe('bundled entries', () => {
	test('inlines shared modules instead of emitting a shared chunk', async () => {
		await using fixture = await createFixture({
			'package.json': createPackageJson({
				type: 'module',
				exports: {
					'./a': './dist/a.bundled.js',
					'./b': './dist/b.js',
					'./c': './dist/c.js',
				},
			}),
			src: {
				'shared.ts': sharedSource,
				'a.ts': entrySource('a'),
				'b.ts': entrySource('b'),
				'c.ts': entrySource('c'),
			},
		});

		const pkgrollProcess = await pkgroll([], {
			cwd: fixture.path,
		});
		expect(pkgrollProcess.stderr).toBe('');

		const files = await fs.readdir(fixture.getPath('dist'));
		files.sort();
		expect(files).toHaveLength(4);
		expect(files).toContain('a.bundled.js');
		expect(files).toContain('b.js');
		expect(files).toContain('c.js');
		// The one remaining file is the chunk shared by b and c
		const chunkFile = files.find(file => file.startsWith('shared-'));
		expect(chunkFile).toBeTruthy();

		const bundled = await fixture.readFile('dist/a.bundled.js', 'utf8');
		expect(bundled).toMatch('sharedValue');
		expect(bundled).not.toMatch(chunkFile!);

		for (const file of ['b.js', 'c.js']) {
			const content = await fixture.readFile(`dist/${file}`, 'utf8');
			expect(content).toMatch(chunkFile!);
		}
	});

	test('supports dual-format bundled entries', async () => {
		await using fixture = await createFixture({
			'package.json': createPackageJson({
				exports: {
					'./a': {
						import: './dist/a.bundled.mjs',
						require: './dist/a.bundled.cjs',
					},
					'./b': './dist/b.mjs',
				},
			}),
			src: {
				'shared.ts': sharedSource,
				'a.ts': entrySource('a'),
				'b.ts': entrySource('b'),
			},
		});

		const pkgrollProcess = await pkgroll([], {
			cwd: fixture.path,
		});
		expect(pkgrollProcess.stderr).toBe('');

		const files = await fs.readdir(fixture.getPath('dist'));
		files.sort();
		expect(files).toStrictEqual([
			'a.bundled.cjs',
			'a.bundled.mjs',
			'b.mjs',
		]);

		for (const file of files) {
			const content = await fixture.readFile(`dist/${file}`, 'utf8');
			expect(content).toMatch('sharedValue');
		}
	});
});
