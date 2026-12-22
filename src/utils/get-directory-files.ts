import fs from 'node:fs/promises';
import path from 'node:path/posix';

const safeReaddir = async (searchPath: string) => {
	try {
		return await fs.readdir(searchPath, { withFileTypes: true });
	} catch (error) {
		// Directory doesn't exist - can happen when package.json exports reference
		// source directories that don't exist yet (e.g., optional wildcard patterns)
		const { code } = (error as NodeJS.ErrnoException);
		if (code === 'ENOENT') {
			return [];
		}
		throw error;
	}
};

const getDirectoryFilesRecursive = async (
	searchPath: string,
	basePath: string,
	ancestors: ReadonlySet<string> = new Set(),
): Promise<string[]> => {
	const entries = await safeReaddir(searchPath);
	const files = await Promise.all(
		entries.map(async (entry) => {
			const fullPath = path.join(searchPath, entry.name);

			if (entry.isDirectory() || entry.isSymbolicLink()) {
				// Dirent does not follow symlinks, so a symlinked source file
				// or directory is neither isFile() nor isDirectory() and was
				// silently skipped by wildcard expansion. Stat follows the
				// link; a broken link is skipped like a missing directory.
				let stats;
				try {
					stats = await fs.stat(fullPath);
				} catch (error) {
					if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
						return [];
					}
					throw error;
				}
				if (stats.isFile()) {
					return path.relative(basePath, fullPath);
				}
				if (stats.isDirectory()) {
					// Guard against directory symlink cycles (a link back to
					// an ancestor) while still listing the same directory
					// reached through sibling links.
					const realPath = await fs.realpath(fullPath);
					if (ancestors.has(realPath)) {
						return [];
					}
					return getDirectoryFilesRecursive(
						fullPath,
						basePath,
						new Set([...ancestors, realPath]),
					);
				}
				return [];
			}
			if (entry.isFile()) {
				return path.relative(basePath, fullPath);
			}
			return [];
		}),
	);
	return files.flat();
};

// Cache directory scans to avoid scanning same directory multiple times
// Key: search path, Value: promise resolving to file list
const directoryCache = new Map<string, Promise<string[]>>();

/**
 * Recursively list all file paths in a directory (with caching)
 * @param searchPath - Directory to search in (expected to use forward slashes)
 * @returns Array of relative file paths with forward slashes (e.g., ["foo.js", "bar/baz.js"])
 */
export const getDirectoryFiles = async (
	searchPath: string,
): Promise<string[]> => {
	let filesPromise = directoryCache.get(searchPath);
	if (!filesPromise) {
		filesPromise = fs.realpath(searchPath)
			.catch(() => undefined)
			.then(realPath => getDirectoryFilesRecursive(
				searchPath,
				searchPath,
				realPath ? new Set([realPath]) : new Set(),
			));
		directoryCache.set(searchPath, filesPromise);
	}
	return filesPromise;
};
