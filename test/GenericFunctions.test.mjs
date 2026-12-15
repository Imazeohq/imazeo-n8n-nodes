import helpers from '../nodes/Imazeo/GenericFunctions.ts';
import features from '../nodes/Imazeo/Features.ts';
import nodeModule from '../nodes/Imazeo/Imazeo.node.ts';
import workflow from 'n8n-workflow';
import manifest from '../package.json' with { type: 'json' };
import codex from '../nodes/Imazeo/Imazeo.node.json' with { type: 'json' };
import transformExample from '../workflows/02-transform-url.json' with { type: 'json' };
const { NodeHelpers } = workflow;
const { Imazeo } = nodeModule;

const { buildTransformBody, extensionForContentType, normalizeBaseUrl, pickHeader, projectPath } =
	helpers;

function assertEqual(actual, expected) {
	if (actual !== expected) {
		throw new Error(`Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
	}
}

function assertDeepEqual(actual, expected) {
	const left = JSON.stringify(actual);
	const right = JSON.stringify(expected);
	if (left !== right) {
		throw new Error(`Expected ${right}, got ${left}`);
	}
}

function assertThrows(fn, pattern) {
	try {
		fn();
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		if (pattern.test(message)) return;
		throw error;
	}
	throw new Error(`Expected throw matching ${pattern}`);
}

const cases = [
	[
		'Codex and example workflow use the registered node type',
		() => {
			assertEqual(codex.node, `${manifest.name}.${new Imazeo().description.name}`);
			assertEqual(transformExample.nodes[1].type, codex.node);
		},
	],
	[
		'old transform workflows and the new example produce the same request',
		async () => {
			const current = transformExample.nodes[1].parameters;
			const { transformOptions, ...common } = current;
			for (const params of [current, { ...common, ...transformOptions }]) {
				const requests = [];
				await executeNode(params, requests);
				assertDeepEqual(requests[0].body.transform, {
					width: 400,
					height: 400,
					fit: 'cover',
					format: 'webp',
					quality: 80,
				});
			}
			const requests = [];
			await executeNode({ ...common, transformOptions: { width: 320 } }, requests);
			assertDeepEqual(requests[0].body.transform, {
				width: 320,
				fit: 'inside',
				format: 'webp',
				quality: 80,
			});
		},
	],
	[
		'PDF page selection survives n8n normalization and keeps render-only fields scoped',
		async () => {
			for (const [operation, params, expected] of [
				['render', {}, { pages: '1' }],
				['render', { pages: '1', pdfOptions: { all: true } }, { all: true }],
				[
					'render',
					{ pages: '1', pdfOptions: { rangeStart: 2, rangeEnd: 4 } },
					{ rangeStart: 2, rangeEnd: 4 },
				],
				['extract', { pages: '2,5', pdfOptions: { all: true } }, { pages: '2,5' }],
			]) {
				const requests = [];
				await executeNode({ resource: 'pdf', operation, ...params }, requests);
				assertDeepEqual(
					requests[0].qs,
					operation === 'render' ? { ...expected, format: 'png' } : expected,
				);
			}
			const requests = [];
			await assertRejects(
				() =>
					executeNode(
						{ resource: 'pdf', operation: 'render', pdfOptions: { all: true, pages: '2' } },
						requests,
					),
				/Choose pages, a range, or All Pages/,
			);
			assertEqual(requests.length, 0);
		},
	],
	[
		'legacy sync headers and the conditional ETag survive saved workflow loading',
		async () => {
			const requests = [];
			await executeNode(
				{
					resource: 'qr',
					operation: 'generate',
					content: 'Imazeo',
					idempotencyKey: 'saved-key',
					transparent: true,
				},
				requests,
			);
			assertEqual(requests[0].headers['Idempotency-Key'], 'saved-key');
			assertEqual(requests[0].body.transparent, true);
			const result = await executeNode(
				{
					resource: 'transform',
					operation: 'download',
					transformationId: 'cached',
					ifNoneMatch: '"etag"',
				},
				requests,
				(request) => {
					assertEqual(request.headers['If-None-Match'], '"etag"');
					assertEqual(request.ignoreHttpStatusErrors, true);
					return { statusCode: 304 };
				},
			);
			assertDeepEqual(result[0][0].json, { notModified: true, transformationId: 'cached' });
			assertEqual(result[0][0].binary, undefined);
		},
	],
	[
		'binary request errors retain API details and conditional requests still reject failures',
		async () => {
			const download = {
				resource: 'transform',
				operation: 'download',
				transformationId: 'cached',
				downloadOptions: { ifNoneMatch: '"etag"' },
			};
			const payload = Buffer.from(
				JSON.stringify({ error: { code: 'RATE_LIMITED', message: 'Slow down' } }),
			);
			const headers = { 'x-request-id': 'req-123', 'retry-after': '15' };
			for (const send of [
				() => ({ statusCode: 429, body: payload, headers }),
				() => {
					throw new workflow.NodeApiError(mockContext({}, []).getNode(), {
						response: { status: 429, data: payload, headers },
					});
				},
			]) {
				const error = await assertRejects(() => executeNode(download, [], send), /Slow down/);
				assertEqual(error.httpCode, '429');
				assertEqual(error.context.itemIndex, 0);
				assertEqual(error.description.includes('Request ID: req-123'), true);
				assertEqual(error.description.includes('Retry-After: 15'), true);
			}
		},
	],
	[
		'project context uses the configured credential and preserves the result metadata',
		async () => {
			const ctx = mockContext({}, []);
			const data = { projectId: 'project', keyId: 'key' };
			const meta = { requestId: 'request' };
			ctx.helpers.httpRequestWithAuthentication = async (credential, request) => {
				assertEqual(credential, 'imazeoApi');
				assertEqual(request.method, 'GET');
				assertEqual(request.url, 'https://api.imazeo.com/v1/api-key/context');
				return { statusCode: 200, headers: {}, body: { success: true, data, meta } };
			};
			const result = await features.executeFeature.call(
				ctx,
				'project',
				'context',
				0,
				'https://api.imazeo.com',
				'',
			);
			assertDeepEqual(result, [{ json: { data, meta }, pairedItem: { item: 0 } }]);
		},
	],
	[
		'record IDs are visible for conversion save and artifact operations',
		() => {
			const fields = features.featureProperties.filter((field) => field.name === 'recordId');
			for (const [resource, operation] of [
				['conversion', 'save'],
				['artifact', 'get'],
				['artifact', 'download'],
				['artifact', 'delete'],
			]) {
				assertEqual(
					fields.some((field) => NodeHelpers.displayParameter({ resource, operation }, field)),
					true,
				);
			}
			assertEqual(
				fields.some((field) =>
					NodeHelpers.displayParameter({ resource: 'artifact', operation: 'save' }, field),
				),
				false,
			);
		},
	],
	[
		'conversion request keeps quote, idempotency, upload bytes and false options',
		async () => {
			for (const engine of ['docx', 'xlsx']) {
				const requests = [];
				const params = {
					conversionEngine: engine,
					featureBinaryProperty: 'data',
					featureQuery: engine === 'docx' ? '{"renderHeaders":false}' : '{"showGridLines":false}',
					idempotencyKey: 'c37368a9-ed6f-4a78-9fb0-bb577368bde9',
					quoteId: 'b90144bd-1ef3-49db-84fc-28de61bb1e99',
				};
				const ctx = mockContext(params, requests);
				const result = await features.executeFeature.call(
					ctx,
					'conversion',
					'create',
					0,
					'https://api.imazeo.com',
					'project',
				);
				assertEqual(requests.length, 1);
				assertEqual(
					requests[0].url,
					'https://api.imazeo.com/v1/projects/project/conversions/' + engine,
				);
				assertEqual(requests[0].headers['Idempotency-Key'], params.idempotencyKey);
				assertEqual(requests[0].headers['X-Quote-ID'], params.quoteId);
				assertEqual(requests[0].headers['X-Upload-Length'], 3);
				assertEqual(requests[0].headers['User-Agent'], `Imazeo-n8n/${manifest.version}`);
				assertEqual(requests[0].qs[engine === 'docx' ? 'renderHeaders' : 'showGridLines'], false);
				assertEqual(requests[0].disableFollowRedirect, true);
				assertEqual(await requests[0].body.get('file').text(), 'abc');
				assertEqual(result[0].json.data.id, 'record');
			}
		},
	],
	[
		'website conversion keeps URL in JSON and uses the selected engine',
		async () => {
			const requests = [];
			await features.executeFeature.call(
				mockContext(
					{
						conversionEngine: 'website',
						websiteUrl: 'https://imazeo.com',
						idempotencyKey: 'key',
						quoteId: 'quote',
					},
					requests,
				),
				'conversion',
				'create',
				0,
				'https://api.imazeo.com',
				'project',
			);
			assertDeepEqual(requests[0].body, { url: 'https://imazeo.com' });
			assertEqual(requests[0].headers['Content-Type'], 'application/json');
		},
	],
	[
		'missing conversion headers fail before sending',
		async () => {
			const requests = [];
			try {
				await features.executeFeature.call(
					mockContext({ conversionEngine: 'docx' }, requests),
					'conversion',
					'create',
					0,
					'https://api.imazeo.com',
					'project',
				);
			} catch (error) {
				assertEqual(requests.length, 0);
				if (/requires an idempotency key and quote ID/.test(error.message)) return;
				throw error;
			}
			throw new Error('Expected missing processing metadata to fail');
		},
	],
	[
		'dynamic updates send a revision and preserve false analytics settings',
		async () => {
			const requests = [];
			await features.executeFeature.call(
				mockContext(
					{
						recordId: 'code',
						idempotencyKey: 'key',
						featureBody: { expectedRevision: 0, analyticsEnabled: false, status: 'paused' },
					},
					requests,
				),
				'dynamicCode',
				'update',
				0,
				'https://api.imazeo.com',
				'project',
			);
			assertEqual(requests[0].method, 'PATCH');
			assertDeepEqual(requests[0].body, {
				expectedRevision: 0,
				analyticsEnabled: false,
				status: 'paused',
			});
		},
	],
	[
		'artifact save sends text fields and a JSON snapshot',
		async () => {
			const requests = [];
			await features.executeFeature.call(
				mockContext(
					{
						featureBody: {
							kind: 'qr',
							displayName: 'Company QR',
							contentType: 'image/png',
							requestSnapshot: { format: 'png' },
						},
					},
					requests,
				),
				'artifact',
				'save',
				0,
				'https://api.imazeo.com',
				'project',
			);
			assertEqual(requests[0].body.get('kind'), 'qr');
			assertEqual(requests[0].body.get('requestSnapshot'), '{"format":"png"}');
		},
	],
	[
		'output summary exposes query options and sends the requested scope',
		async () => {
			const query = features.featureProperties.find((property) => property.name === 'featureQuery');
			assertEqual(query.displayOptions.show.operation.includes('summary'), true);
			const requests = [];
			await features.executeFeature.call(
				mockContext({ featureQuery: { scope: 'generated' } }, requests),
				'output',
				'summary',
				0,
				'https://api.imazeo.com',
				'project',
			);
			assertEqual(requests[0].url, 'https://api.imazeo.com/v1/projects/project/outputs/summary');
			assertDeepEqual(requests[0].qs, { scope: 'generated' });
		},
	],
	[
		'feature query JSON rejects arrays and null',
		() => {
			assertThrows(() => features.parseObject('[]'), /JSON object/);
			assertThrows(() => features.parseObject('null'), /JSON object/);
		},
	],
	[
		'normalizeBaseUrl keeps production origin',
		() => {
			assertEqual(normalizeBaseUrl('https://api.imazeo.com'), 'https://api.imazeo.com');
		},
	],
	[
		'normalizeBaseUrl strips trailing slash and accidental /v1',
		() => {
			assertEqual(normalizeBaseUrl('https://api.imazeo.com/v1/'), 'https://api.imazeo.com');
		},
	],
	[
		'normalizeBaseUrl rejects credentials in the URL',
		() => {
			assertThrows(() => normalizeBaseUrl('https://user:pass@api.imazeo.com'), /credentials/);
		},
	],
	[
		'projectPath builds versioned project paths',
		() => {
			assertEqual(
				projectPath('https://api.imazeo.com', 'proj-1', 'tools', 'qr'),
				'https://api.imazeo.com/v1/projects/proj-1/tools/qr',
			);
		},
	],
	[
		'buildTransformBody builds imageId requests with transform options',
		() => {
			const body = buildTransformBody({
				sourceMode: 'imageId',
				imageId: 'img_1',
				mode: 'CACHE',
				width: 320,
				format: 'webp',
				flip: true,
			});
			assertDeepEqual(body, {
				imageId: 'img_1',
				mode: 'CACHE',
				transform: {
					width: 320,
					format: 'webp',
					flip: true,
				},
			});
		},
	],
	[
		'buildTransformBody requires exactly one source',
		() => {
			assertThrows(() => buildTransformBody({ sourceMode: 'url' }), /Image URL/);
		},
	],
	[
		'extensionForContentType maps content types',
		() => {
			assertEqual(extensionForContentType('image/png; charset=binary'), 'png');
			assertEqual(extensionForContentType('application/pdf'), 'pdf');
		},
	],
	[
		'pickHeader reads headers case-insensitively',
		() => {
			assertEqual(pickHeader({ 'X-Request-Id': 'abc' }, 'x-request-id'), 'abc');
		},
	],
];

let failed = 0;
for (const [name, run] of cases) {
	try {
		await run();
		console.log(`ok - ${name}`);
	} catch (error) {
		failed += 1;
		console.error(`not ok - ${name}`);
		console.error(error);
	}
}

if (failed > 0) {
	console.error(`${failed} failed`);
	process.exit(1);
}

console.log(`${cases.length} passed`);

function mockContext(params, requests) {
	return {
		getNode: () => ({
			name: 'Imazeo',
			type: 'imazeo',
			typeVersion: 1,
			position: [0, 0],
			parameters: {},
		}),
		getNodeParameter: (name, _i, fallback) => params[name] ?? fallback,
		helpers: {
			assertBinaryData: () => ({ fileName: 'document.xlsx', mimeType: 'application/octet-stream' }),
			getBinaryDataBuffer: async () => Buffer.from('abc'),
			httpRequestWithAuthentication: async (_credential, request) => {
				requests.push(request);
				return {
					statusCode: 200,
					headers: { 'content-type': 'application/json' },
					body: { success: true, data: { id: 'record' }, meta: { requestId: 'request' } },
				};
			},
		},
	};
}

async function executeNode(params, requests, respond) {
	const node = new Imazeo();
	const loaded = NodeHelpers.getNodeParameters(node.description.properties, params, true, false);
	const context = mockContext(loaded, requests);
	context.getInputData = () => [{ json: {} }];
	context.getCredentials = async () => ({
		baseUrl: 'https://api.imazeo.com',
		projectId: 'project',
	});
	context.continueOnFail = () => false;
	context.helpers.prepareBinaryData = async (_buffer, fileName, mimeType) => ({
		fileName,
		mimeType,
	});
	context.helpers.httpRequestWithAuthentication = async (_credential, request) => {
		requests.push(request);
		return (
			respond?.(request) ?? {
				statusCode: 200,
				headers: { 'content-type': 'image/png' },
				body: Buffer.from('abc'),
			}
		);
	};
	return node.execute.call(context);
}

async function assertRejects(run, pattern) {
	try {
		await run();
	} catch (error) {
		if (pattern.test(error.message)) return error;
		throw error;
	}
	throw new Error(`Expected rejection matching ${pattern}`);
}
