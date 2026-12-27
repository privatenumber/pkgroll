import path from 'node:path';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import type { RollupOutput } from 'rollup';
import { formatPath } from './log.ts';
import { slash } from './normalize-path.ts';

const compress = promisify(gzip);

// Measure the final Rollup output, not other files left in the destination.
export const getOutputSizes = (
	directory: string,
	output: RollupOutput['output'],
) => Promise.all(output.map(async (file) => {
	const content = file.type === 'chunk' ? file.code : file.source;
	const compressed = await compress(content);
	return {
		file: slash(formatPath(path.join(directory, file.fileName))),
		size: `${Buffer.byteLength(content)} B`,
		gzip: `${compressed.byteLength} B`,
	};
}));

export const printOutputSizes = (sizes: Awaited<ReturnType<typeof getOutputSizes>>) => {
	if (sizes.length === 0) {
		return;
	}

	// Multiple builds finish in parallel. Keep the report in path order.
	sizes.sort((a, b) => a.file.localeCompare(b.file));
	const rows = [{
		file: 'File',
		size: 'Size',
		gzip: 'Gzip',
	}, ...sizes];
	const fileWidth = Math.max(...rows.map(row => row.file.length));
	const sizeWidth = Math.max(...rows.map(row => row.size.length));
	const gzipWidth = Math.max(...rows.map(row => row.gzip.length));
	process.stdout.write(rows.map(({ file, size, gzip: compressed }) => (
		`${file.padEnd(fileWidth)}  ${size.padStart(sizeWidth)}  ${compressed.padStart(gzipWidth)}\n`
	)).join(''));
};
