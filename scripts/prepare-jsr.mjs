import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const output = process.argv[2];
if (!output) throw new Error('Usage: node scripts/prepare-jsr.mjs <new-directory>');

const { name, version } = JSON.parse(readFileSync('package.json', 'utf8'));
if (
	process.env.GITHUB_REF_TYPE === 'tag' &&
	process.env.GITHUB_REF_NAME.replace(/^v/, '') !== version
) {
	throw new Error(
		`Release tag ${process.env.GITHUB_REF_NAME} does not match package version ${version}.`,
	);
}
const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
const workflowVersion = lock.packages['node_modules/n8n-workflow'].version;
const files = [
	'nodes',
	'credentials',
	'workflows',
	'README.md',
	'LICENSE.md',
	'CHANGELOG.md',
	'CONTRIBUTING.md',
	'SECURITY.md',
];
mkdirSync(output);
for (const file of files) cpSync(file, join(output, file), { recursive: true });

const genericFunctions = join(output, 'nodes', 'Imazeo', 'GenericFunctions.ts');
const source = readFileSync(genericFunctions, 'utf8');
const versionImport = "import { version } from '../../package.json';";
if (!source.includes(versionImport)) throw new Error('Could not locate the n8n version import.');
writeFileSync(
	genericFunctions,
	source.replace(versionImport, `const version = ${JSON.stringify(version)};`),
);

writeFileSync(
	join(output, 'deno.json'),
	JSON.stringify(
		{
			name,
			version,
			exports: {
				'.': './nodes/Imazeo/Imazeo.node.ts',
				'./credentials': './credentials/ImazeoApi.credentials.ts',
			},
			unstable: ['sloppy-imports'],
			imports: {
				// Use the upstream CommonJS entry and types because its ESM build omits file extensions.
				'n8n-workflow': `npm:n8n-workflow@${workflowVersion}/dist/cjs/index.js`,
			},
		},
		null,
		2,
	),
);
