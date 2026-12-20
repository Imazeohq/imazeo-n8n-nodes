import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import workflow from 'n8n-workflow';
import credentialModule from '../credentials/ImazeoApi.credentials.ts';
import nodeModule from '../nodes/Imazeo/Imazeo.node.ts';
import contract from '../nodes/Imazeo/Contract.ts';
import media from '../nodes/Imazeo/MediaProperties.ts';
import routes from './routes.json' with { type: 'json' };
import pkg from '../package.json' with { type: 'json' };

const credentialTest = new credentialModule.ImazeoApi().test.request;
const expressions = new workflow.Expression();
const testOrigin = (baseUrl) =>
	expressions.resolveSimpleParameterValue(credentialTest.baseURL, { $credentials: { baseUrl } });
assert.equal(credentialTest.disableFollowRedirect, true);
assert.equal(testOrigin('https://api.imazeo.com/v1/'), 'https://api.imazeo.com');
assert.equal(testOrigin('https://api.imazeo.com'), 'https://api.imazeo.com');
assert.equal(testOrigin('http://api.imazeo.com'), '');

const node = new nodeModule.Imazeo();
const projectId = 'eecf7f4c-f638-47d2-a33c-4176cc385d12';
const recordId = 'ff971e72-0152-4857-9091-734b70c1c41c';
const idempotencyKey = 'ebb59f58-acd9-4032-a72a-b26083187054';
const quoteId = 'a640a910-ea07-4c27-b6c4-62e287eb47dc';
const url = 'https://imazeo.com/';
const html = '<h1>Order summary</h1>';
const base64 = (s) => Buffer.from(s).toString('base64');
const success = (data) => ({ success: true, data, meta: { requestId: 'test' } });
const json = (data) => ({
	headers: { 'content-type': 'application/json; charset=utf-8' },
	body: Buffer.from(JSON.stringify(success(data))),
});
const seen = new Set();
const requests = [];
const fields = node.description.properties;

async function run(params, response, items = 1, continueOnFail = false) {
	const loaded = workflow.NodeHelpers.getNodeParameters(fields, params, true, false);
	const ctx = {
		getNode: () => ({
			name: 'Imazeo',
			parameters: loaded,
			typeVersion: 1,
			type: pkg.name + '.imazeo',
			position: [0, 0],
		}),
		getInputData: () => Array.from({ length: items }, () => ({ json: {} })),
		getNodeParameter: (key, i, fallback) => loaded[key] ?? fallback,
		getCredentials: async () => ({ baseUrl: 'https://api.imazeo.com', projectId }),
		continueOnFail: () => continueOnFail,
		helpers: {
			assertBinaryData: (_, key) => ({ fileName: key + '.png', mimeType: 'image/png' }),
			getBinaryDataBuffer: async (i, key) => Buffer.from(key + i),
			prepareBinaryData: async (buffer, fileName, mimeType) => ({
				fileName,
				mimeType,
				data: buffer.toString('base64'),
			}),
			httpRequestWithAuthentication: async (auth, r) => {
				requests.push(r);
				assert.equal(auth, 'imazeoApi');
				assert.equal(r.disableFollowRedirect, true);
				const target = new URL(r.url);
				assert.equal(target.origin, 'https://api.imazeo.com');
				const path = target.pathname.replace(projectId, '{projectId}').replace(recordId, '{id}');
				const hit = Object.entries(routes).find(
					([, v]) => v.method === r.method && v.path === path,
				);
				assert.ok(hit, r.method + ' ' + path);
				const [id, route] = hit;
				seen.add(id);
				for (const name of Object.keys(r.qs ?? {}))
					assert.ok(route.query.includes(name), id + ' query ' + name);
				for (const name of r.body instanceof FormData ? r.body.keys() : Object.keys(r.body ?? {}))
					assert.ok(route.body.includes(name), id + ' body ' + name);
				for (const name of route.headers)
					assert.ok(
						Object.keys(r.headers).some(
							(key) => key.toLowerCase() === name.toLowerCase() && r.headers[key],
						),
						id + ' header ' + name,
					);
				if (response) return response;
				if (id.endsWith('_context')) return { body: success({ projectId }) };
				if (r.encoding !== 'arraybuffer')
					return { body: success(id.endsWith('_list') ? [] : { id: recordId }) };
				return { headers: { 'content-type': 'application/pdf' }, body: Buffer.from('%PDF-') };
			},
		},
	};
	return (await node.execute.call(ctx))[0];
}
const sample = {
	docHtml: html,
	docUrl: url,
	docImageId: recordId,
	docPassword: 'test-only',
	docLayout: '1:90',
	docSplitMode: 'ranges',
	docRanges: '1-2,4',
	docText: 'Reviewed',
	docPageSize: 'A4',
	docCropBox: '10,20,980,960',
	docBoxes: '[{"page":1,"left":0,"top":10,"right":700,"bottom":85}]',
	docValues: '[{"name":"approved","value":false}]',
};
for (const [op, tool] of Object.entries(media.tools)) {
	const params = {
		...sample,
		resource: tool.resource,
		operation: op,
		documentOptions: { idempotencyKey, quoteId },
	};
	if (op === 'metadata') params.documentOptions.title = '';
	const responses = {
		thumbnails: { thumbnails: [null, base64('page')], maxPages: 100 },
		formSource: { fields: [] },
		metadataSource: { title: 'Read me' },
		cropSource: { pageNumber: 1, png: base64('crop') },
		redactSource: { pageNumber: 1, png: base64('mark') },
		split: {
			parts: [
				{ start: 1, end: 2, pdf: base64('one') },
				{ start: 4, end: 4, pdf: base64('two') },
			],
		},
		images: {
			images: [
				{ page: 1, png: base64('image1') },
				{ page: 1, png: base64('image2') },
			],
		},
	};
	const output = await run(params, responses[op] ? json(responses[op]) : undefined);
	const req = requests.at(-1);
	assert.equal(req.url, 'https://api.imazeo.com/v1/projects/' + projectId + '/' + tool.path);
	const route = contract.mediaRoutes[tool.path];
	assert.equal(req.headers['Idempotency-Key'], route.processing ? idempotencyKey : undefined);
	assert.equal(req.headers['X-Quote-ID'], route.processing ? quoteId : undefined);
	if (route.multipart) assert.equal(req.body.getAll('file').length, 1);
	if (op === 'metadata') assert.equal(req.body.get('title'), '');
	if (op === 'formFields') assert.equal(req.body.get('values'), sample.docValues);
	if (op === 'thumbnails') {
		assert.equal(output[0].json.available, false);
		assert.equal(output[1].json.pageNumber, 2);
	}
	if (op === 'split') {
		assert.equal(output[1].json.start, 4);
		assert.equal(output[0].binary.data.data, base64('one'));
	}
	if (op === 'images') {
		assert.equal(output.length, 2);
		assert.equal(output[1].binary.data.data, base64('image2'));
	}
	if (op === 'protect' || op === 'unlock')
		assert.equal(req.body.get('password'), sample.docPassword);
	if (op === 'htmlToImage' || op === 'htmlToPdf') assert.equal(req.body.html, html);
	for (const item of output) assert.deepEqual(item.pairedItem, { item: 0 });
}
const original = {
	image: ['getAll', 'get', 'delete', 'download', 'upload'],
	transform: ['getAll', 'delete', 'get', 'create', 'download'],
	qr: ['generate'],
	barcode: ['generate'],
	pdf: ['info', 'render', 'merge', 'extract'],
	conversion: ['get', 'list', 'save', 'lookup', 'cancel', 'download', 'capabilities'],
	credit: ['quote'],
	project: ['context'],
	output: ['summary', 'list'],
	processing: ['lookup', 'get', 'result'],
	dynamicCode: ['analytics', 'capabilities', 'list', 'create', 'get', 'update', 'export'],
	artifact: ['get', 'list', 'delete', 'save', 'download'],
};
const common = {
	recordId,
	imageId: recordId,
	transformationId: recordId,
	websiteUrl: url,
	idempotencyKey,
	quoteId,
	content: '12345',
};
for (const [resource, ops] of Object.entries(original)) {
	for (const operation of ops) {
		const params = { resource, operation, ...common };
		if (resource === 'artifact') params.artifactFields = { kind: 'qr' };
		if (resource === 'processing')
			params.processingFields = { kind: 'pdf.ocr', key: idempotencyKey };
		if (resource === 'credit') params.processingFields = { kind: 'pdf.ocr' };
		if (resource === 'dynamicCode')
			params.featureBody =
				operation === 'update'
					? { expectedRevision: 1, status: 'paused' }
					: { name: 'Product', destination: url };
		await run(params);
	}
}
for (const conversionEngine of ['docx', 'xlsx', 'pptx', 'website'])
	await run({ ...common, resource: 'conversion', operation: 'create', conversionEngine });
assert.deepEqual([...seen].sort(), Object.keys(routes).sort());
console.log('Covered all ' + seen.size + ' project-key routes through n8n parameter loading.');

const pdfEdit = {
	resource: 'pdfEdit',
	operation: 'watermark',
	docType: 'image',
	watermarkInput: 'stamp',
	documentOptions: { size: 100, fontSize: 16 },
};
await run(pdfEdit);
let req = requests.at(-1);
assert.deepEqual(req.qs, { type: 'image', size: 100 });
assert.deepEqual([...req.body.keys()], ['file', 'image']);
assert.equal(await req.body.get('image').text(), 'stamp0');
await run({
	resource: 'pdf',
	operation: 'organize',
	documentInputs: 'cover,body',
	docLayout: '1:0,2/4:90',
});
assert.deepEqual(
	await Promise.all(
		requests
			.at(-1)
			.body.getAll('file')
			.map((f) => f.text()),
	),
	['cover0', 'body0'],
);
const office = {
	resource: 'createPdf',
	operation: 'docxToPdf',
	documentOptions: {
		renderHeaders: false,
		docPassword: 'test-only',
		docPreview: true,
		docMarginTop: 0,
		docMarginRight: 12.5,
		scale: 1.25,
		output: 'report',
	},
};
const result = await run(
	office,
	json({ pdf: base64('%PDF-'), firstPage: base64('PNG'), pageCount: 2 }),
	2,
);
req = requests.at(-1);
assert.deepEqual(req.qs, { renderHeaders: false, scale: 1.25 });
assert.deepEqual(JSON.parse(req.body.get('pdf')), {
	password: 'test-only',
	preview: true,
	marginTop: 0,
	marginRight: 12.5,
});
assert.equal(result[1].binary.report.mimeType, 'application/pdf');
assert.equal(result[1].binary.preview.mimeType, 'image/png');
assert.equal(result[1].pairedItem.item, 1);
assert.equal(JSON.stringify(result).includes('test-only'), false);
await run({
	resource: 'artifact',
	operation: 'save',
	featureBody: {
		file: 'duplicate',
		kind: 'pdf_protect',
		contentType: 'application/pdf',
		password: 'test-only',
		requestSnapshot: {},
	},
});
req = requests.at(-1);
assert.equal(req.body.getAll('file').length, 1);
assert.equal([...req.body.keys()].at(-1), 'file');
assert.equal(req.body.get('password'), 'test-only');
assert.equal(req.body.get('file').type, 'application/pdf');
assert.equal(req.headers['X-Upload-Length'], 5);
await run({
	...common,
	resource: 'conversion',
	operation: 'create',
	conversionEngine: 'docx',
	featureOptions: { featureQuery: { renderFooters: false } },
});
assert.deepEqual(requests.at(-1).qs, { renderFooters: false });
await run({
	...common,
	resource: 'dynamicCode',
	operation: 'analytics',
	featureOptions: { featureQuery: { bot: false, days: 7 } },
});
assert.deepEqual(requests.at(-1).qs, { bot: false, days: 7 });
await run({
	resource: 'transform',
	operation: 'create',
	sourceMode: 'imageId',
	imageId: recordId,
	transformOptions: {
		negate: true,
		optimize: false,
		trimThreshold: 15,
		crop: { top: 0, left: 0, width: 20, height: 40 },
	},
});
const transform = requests.at(-1).body.transform;
assert.deepEqual(transform.trim, { threshold: 15 });
assert.equal(transform.crop.width, 20);
assert.equal(transform.optimize, false);
const invalid = [
	{ resource: 'credit', operation: 'quote', processingFields: { kind: 'pdf.ocr', units: 2 } },
	{
		resource: 'credit',
		operation: 'quote',
		processingFields: { kind: 'website.capture', remote: true },
	},
	{ resource: 'pdf', operation: 'render', pdfOptions: { rangeStart: 1, rangeEnd: 11 } },
	{ ...pdfEdit, watermarkInput: 'data' },
	{ resource: 'pdfEdit', operation: 'redact', docBoxes: '[{"page":1}]' },
	{
		resource: 'pdfEdit',
		operation: 'formFields',
		docValues: '[{"name":"x","value":null},{"name":"x","value":true}]',
	},
	{ resource: 'pdfEdit', operation: 'crop', docCropBox: '800,50,200,950' },
	{ resource: 'pdf', operation: 'organize', docLayout: '2/1:90' },
	{ resource: 'pdf', operation: 'split', docRanges: '8-2' },
	{ resource: 'pdfEdit', operation: 'protect', docPassword: 'x'.repeat(128) },
	{ resource: 'artifact', operation: 'save', featureBody: { kind: 'pdf_protect' } },
	{
		resource: 'conversion',
		operation: 'create',
		conversionEngine: 'website',
		websiteUrl: url,
		quoteId,
		idempotencyKey,
		featureOptions: { featureQuery: { password: 'test-only' } },
	},
];
for (const params of invalid) {
	const before = requests.length;
	const rows = await run(params, undefined, 1, true);
	assert.equal(requests.length, before, params.operation);
	assert.ok(rows[0].json.error, params.operation);
	assert.equal(rows[0].json.error.includes('test-only'), false);
}

for (const filename of readdirSync('workflows').filter((name) => name.endsWith('.json'))) {
	const example = JSON.parse(readFileSync('workflows/' + filename, 'utf8'));
	assert.equal(example.active, false);
	const names = new Set(example.nodes.map((n) => n.name));
	for (const n of example.nodes) {
		assert.equal(n.credentials, undefined);
		if (n.type !== pkg.name + '.imazeo') continue;
		const normalized = workflow.NodeHelpers.getNodeParameters(fields, n.parameters, true, false);
		for (const key of Object.keys(n.parameters))
			assert.deepEqual(normalized[key], n.parameters[key], filename + ' ' + key);
	}
	for (const [start, edges] of Object.entries(example.connections)) {
		assert.ok(names.has(start));
		for (const edge of edges.main.flat()) assert.ok(names.has(edge.node));
	}
}
// Resolve the two workflow expressions against real node outputs with simulated HTTP responses.
function workflowSteps(name) {
	const flow = JSON.parse(readFileSync('workflows/' + name + '.json', 'utf8'));
	return flow.nodes.filter((n) => n.type === pkg.name + '.imazeo').map((n) => n.parameters);
}
const [upload, barcode] = workflowSteps('03-upload-and-barcode');
const [image] = await run(upload, { body: success({ _id: recordId }) });
barcode.content = expressions.resolveSimpleParameterValue(barcode.content, { $json: image.json });
await run(barcode, { headers: { 'content-type': 'image/png' }, body: Buffer.from('PNG') });
assert.equal(requests.at(-1).body.content, recordId);

const [quote, checklist] = workflowSteps('05-html-to-pdf');
const [cost] = await run(quote, { body: success({ id: quoteId }) });
assert.equal(requests.at(-1).body.kind, 'pdf.html-to-pdf');
checklist.documentOptions.quoteId = expressions.resolveSimpleParameterValue(
	checklist.documentOptions.quoteId,
	{ $json: cost.json },
);
const [document] = await run(
	checklist,
	json({ pdf: base64('%PDF-'), firstPage: base64('PNG'), pageCount: 1 }),
);
assert.equal(requests.at(-1).headers['X-Quote-ID'], quoteId);
assert.equal(document.binary.data.mimeType, 'application/pdf');
assert.equal(document.binary.preview.mimeType, 'image/png');

const [generate, save] = workflowSteps('06-qr-to-artifact');
const [qr] = await run(generate, {
	headers: { 'content-type': 'image/png' },
	body: Buffer.from('PNG'),
});
assert.equal(qr.binary[save.featureBinaryProperty].mimeType, save.artifactFields.contentType);
await run(save);
assert.equal(requests.at(-1).body.getAll('file').length, 1);
assert.equal(requests.at(-1).body.get('kind'), 'qr');
console.log('Passed media, private field, validation and workflow checks.');
