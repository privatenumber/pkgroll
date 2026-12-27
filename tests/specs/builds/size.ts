import { describe, test, expect } from 'manten';
import { createFixture } from 'fs-fixture';
import { pkgroll } from '../../utils.ts';
import { createPackageJson } from '../../fixtures.ts';

export const size = () => describe('output sizes', () => {
	test('reports only emitted files across formats, including assets and source maps', async () => {
		await using fixture = await createFixture({
			'package.json': createPackageJson({
				main: './dist/index.cjs',
				module: './dist/index.mjs',
				exports: { './data': './dist/nested/data.json' },
			}),
			'src/index.js': 'export const message = "hello";',
			'src/nested/data.json': JSON.stringify({ text: '你好'.repeat(200) }),
			'dist/old.js': 'old build',
		});

		const { stdout } = await pkgroll(['--size', '--sourcemap'], { cwd: fixture.path });
		const files = [
			'dist/index.cjs',
			'dist/index.cjs.map',
			'dist/index.mjs',
			'dist/index.mjs.map',
			'dist/nested/data.json',
		];
		const rows = stdout.split('\n').map(line => line.trim().split(/\s{2,}/));
		expect(rows.shift()).toEqual(['File', 'Size', 'Gzip']);
		expect(rows.map(row => row[0])).toEqual(files.map(file => `./${file}`));

		for (const [index, file] of files.entries()) {
			const content = await fixture.readFile(file);
			expect(rows[index][1]).toBe(`${content.length} B`);
			expect(rows[index][2]).toMatch(/^\d+ B$/);
		}

		// The repetitive UTF-8 asset should compress well.
		expect(Number.parseInt(rows.at(-1)![2], 10)).toBeLessThan(100);
	});

	test('keeps the default build silent', async () => {
		await using fixture = await createFixture({
			'package.json': createPackageJson({ main: './dist/index.js' }),
			'src/index.js': 'export default 1;',
		});
		const { stdout } = await pkgroll([], { cwd: fixture.path });
		expect(stdout).toBe('');
	});
});
