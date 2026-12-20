import type {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestMethods,
	INodeExecutionData,
	INodeProperties,
} from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import {
	extensionForContentType,
	getBinaryBuffer,
	imazeoApiRequest,
	pickHeader,
	validatePassword,
	prepareBinaryItem,
	projectPath,
	readProjectContext,
} from './GenericFunctions';

import { mediaOperations } from './MediaProperties';
import { allowedQueries, artifactKinds, creditKinds } from './Contract';

const operations: Record<string, Array<[string, string, string]>> = {
	conversion: [
		['Cancel', 'cancel', 'Cancel a conversion'],
		['Capabilities', 'capabilities', 'Get conversion capabilities'],
		['Create', 'create', 'Create a conversion'],
		['Download', 'download', 'Download a conversion result'],
		['Get', 'get', 'Get a conversion'],
		['Get Many', 'list', 'List conversions'],
		['Lookup', 'lookup', 'Find a conversion by idempotency key'],
		['Save', 'save', 'Save a conversion result'],
	],
	dynamicCode: [
		['Analytics', 'analytics', 'Get QR scan analytics'],
		['Capabilities', 'capabilities', 'Get dynamic QR capabilities'],
		['Create', 'create', 'Create a dynamic QR link'],
		['Export Analytics', 'export', 'Export QR scans as CSV'],
		['Get', 'get', 'Get a dynamic QR link'],
		['Get Many', 'list', 'List dynamic QR links'],
		['Update', 'update', 'Update a dynamic QR link'],
	],
	artifact: [
		['Delete', 'delete', 'Delete a saved artifact'],
		['Download', 'download', 'Download a saved artifact'],
		['Get', 'get', 'Get a saved artifact'],
		['Get Many', 'list', 'List saved artifacts'],
		['Save', 'save', 'Save binary media as an artifact'],
	],
	output: [
		['Get Many', 'list', 'List project outputs'],
		['Summary', 'summary', 'Get project output counts'],
	],
	credit: [['Quote', 'quote', 'Get a processing credit quote']],
	project: [['Get Context', 'context', 'Get API key context']],
	processing: [
		['Get', 'get', 'Get operation status'],
		['Lookup', 'lookup', 'Find an operation by idempotency key'],
		['Result', 'result', 'Recover an operation result'],
	],
};

const queryPanels = [
	{
		show: {
			resource: ['dynamicCode', 'artifact', 'output'],
			operation: ['list', 'analytics', 'export', 'summary'],
		},
	},
	{ show: { resource: ['conversion'], operation: ['create'] } },
];

const requestVisibility = {
	show: {
		resource: ['qr', 'barcode', 'pdf', 'transform'],
		operation: ['generate', 'info', 'render', 'merge', 'extract', 'create'],
	},
};

export function legacyParameter(name: string): INodeProperties {
	return { displayName: name, name, type: 'hidden', default: '' };
}

export const featureProperties: INodeProperties[] = [
	...Object.entries(operations).map(([resource, items]): INodeProperties => {
		const options = [
			...items.map(([name, value, action]) => ({ name, value, action })),
			...mediaOperations(resource),
		].sort((a, b) => a.name.localeCompare(b.name));
		const initial = items.some(([, value]) => value === 'list') ? 'list' : items[0][1];
		return {
			displayName: 'Operation',
			name: 'operation',
			type: 'options',
			noDataExpression: true,
			displayOptions: { show: { resource: [resource] } },
			options,
			default: initial,
		};
	}),
	{
		displayName: 'Record ID',
		name: 'recordId',
		type: 'string',
		default: '',
		required: true,
		displayOptions: {
			show: {
				resource: ['conversion', 'dynamicCode', 'processing'],
				operation: [
					'get',
					'update',
					'cancel',
					'download',
					'delete',
					'analytics',
					'export',
					'result',
					'save',
				],
			},
		},
		description: 'ID returned by the corresponding create or list operation',
	},
	{
		displayName: 'Record ID',
		name: 'recordId',
		type: 'string',
		default: '',
		required: true,
		displayOptions: { show: { resource: ['artifact'], operation: ['get', 'download', 'delete'] } },
		description: 'ID returned by artifact save or list',
	},
	{
		displayName: 'Engine',
		name: 'conversionEngine',
		required: true,
		type: 'options',
		default: 'docx',
		displayOptions: { show: { resource: ['conversion'], operation: ['create', 'list'] } },
		options: [
			{ name: 'DOCX', value: 'docx' },
			{ name: 'PPTX', value: 'pptx' },
			{ name: 'Website', value: 'website' },
			{ name: 'XLSX', value: 'xlsx' },
		],
	},
	{
		displayName: 'Website URL',
		name: 'websiteUrl',
		type: 'string',
		default: '',
		required: true,
		displayOptions: {
			show: { resource: ['conversion'], operation: ['create'], conversionEngine: ['website'] },
		},
		description: 'Public HTTP(S) page to capture',
	},
	{
		displayName: 'Input Binary Property',
		name: 'featureBinaryProperty',
		type: 'string',
		default: 'data',
		required: true,
		displayOptions: {
			show: { resource: ['conversion'], operation: ['create'] },
			hide: { conversionEngine: ['website'] },
		},
		description: 'Binary property containing the DOCX, XLSX, or PPTX document',
	},
	{
		displayName: 'Input Binary Property',
		name: 'featureBinaryProperty',
		type: 'string',
		default: 'data',
		required: true,
		displayOptions: { show: { resource: ['artifact'], operation: ['save'] } },
		description: 'Binary property containing the media to save',
	},
	{
		displayName: 'Processing Options',
		name: 'processingFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: {
			show: { resource: ['credit', 'processing'], operation: ['quote', 'lookup'] },
		},
		options: [
			{
				displayName: 'Idempotency Key',
				name: 'key',
				type: 'string',
				default: '',
				displayOptions: { show: { '/resource': ['processing'] } },
				description: 'Original UUID v4 for this processing request',
			},
			{
				displayName: 'Kind',
				name: 'kind',
				type: 'options',
				options: creditKinds
					.map((value) => ({ name: value, value }))
					.sort((a, b) => a.name.localeCompare(b.name)),
				default: 'image.transform',
			},
			{
				displayName: 'Remote Image',
				name: 'remote',
				type: 'boolean',
				default: false,
				displayOptions: { show: { '/resource': ['credit'] } },
				description: 'Whether the image input comes from a public URL',
			},
			{
				displayName: 'Units',
				name: 'units',
				type: 'number',
				default: 1,
				displayOptions: { show: { '/resource': ['credit'] } },
				typeOptions: { minValue: 1, maxValue: 10 },
				description: 'Use 1 for a single operation or the page count for rendered PDF pages',
			},
		],
	},
	{
		displayName: 'Artifact Fields',
		name: 'artifactFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: { show: { resource: ['artifact'], operation: ['save'] } },
		options: [
			{
				displayName: 'Content Type',
				name: 'contentType',
				type: 'string',
				default: '',
				description: 'Leave blank to use the incoming file MIME type',
			},
			{
				displayName: 'Display Name',
				name: 'displayName',
				type: 'string',
				default: '',
				description: 'Name of the saved output. Defaults to the incoming filename.',
			},
			{
				displayName: 'Kind',
				name: 'kind',
				type: 'options',
				default: 'qr',
				options: artifactKinds
					.map((value) => ({ name: value, value }))
					.sort((a, b) => a.name.localeCompare(b.name)),
			},
			{
				displayName: 'PDF Password',
				name: 'password',
				type: 'string',
				typeOptions: { password: true },
				default: '',
				description: 'Use a trusted expression for protected or encrypted generated PDFs',
			},
			{
				displayName: 'Request Snapshot',
				name: 'requestSnapshot',
				type: 'json',
				default: '{}',
				description: 'Generation hints only. Exclude credentials, headers and passwords.',
			},
			{ displayName: 'Source Image ID', name: 'sourceImageId', type: 'string', default: '' },
		],
	},
	{
		displayName: 'Request Body',
		name: 'featureBody',
		type: 'json',
		default: '{}',
		displayOptions: {
			show: {
				resource: ['dynamicCode', 'artifact', 'credit', 'processing'],
				operation: ['create', 'update', 'save', 'quote', 'lookup'],
			},
		},
		description:
			'Use name and destination for dynamic links or expectedRevision for updates. For processing and artifact requests, fields selected above override JSON values.',
	},
	...queryPanels.flatMap((queryVisibility): INodeProperties[] => [
		{
			displayName: 'Additional Options',
			name: 'featureOptions',
			type: 'collection',
			default: {},
			placeholder: 'Add Option',
			displayOptions: queryVisibility,
			options: [
				{
					displayName: 'Query Options',
					name: 'featureQuery',
					type: 'json',
					default: '{}',
					description:
						'Rendering options, pagination, output scope, or filters for the selected operation',
				},
			],
		},
		{ ...legacyParameter('featureQuery'), displayOptions: queryVisibility },
	]),
	{
		displayName: 'Idempotency Key',
		name: 'idempotencyKey',
		type: 'string',
		required: true,
		default: '',
		displayOptions: {
			show: { resource: ['conversion', 'dynamicCode'], operation: ['create', 'update', 'lookup'] },
		},
		description: 'UUID v4 for this request. For lookup, use the original conversion key.',
	},
	{ ...legacyParameter('idempotencyKey'), displayOptions: requestVisibility },
	{
		displayName: 'Quote ID',
		name: 'quoteId',
		type: 'string',
		required: true,
		default: '',
		displayOptions: { show: { resource: ['conversion'], operation: ['create'] } },
		description: 'Owned, unexpired credit quote ID for the selected conversion',
	},
	{ ...legacyParameter('quoteId'), displayOptions: requestVisibility },
	{
		displayName: 'Request Options',
		name: 'requestOptions',
		type: 'collection',
		default: {},
		placeholder: 'Add Option',
		displayOptions: requestVisibility,
		options: [
			{
				displayName: 'Idempotency Key',
				name: 'idempotencyKey',
				type: 'string',
				default: '',
				description: 'Use the same UUID v4 only for the same request',
			},
			{
				displayName: 'Quote ID',
				name: 'quoteId',
				type: 'string',
				default: '',
				description: 'Owned, unexpired credit quote ID',
			},
		],
	},
	legacyParameter('transparent'),
	legacyParameter('codeDesign'),
];

export function parseObject(value: unknown): IDataObject {
	let parsed: unknown;
	try {
		parsed = typeof value === 'string' ? JSON.parse(value) : value;
	} catch {
		parsed = undefined;
	}
	if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
		throw new Error('Expected a JSON object');
	return parsed as IDataObject;
}

export function requestHeaders(this: IExecuteFunctions, i: number): IDataObject {
	const headers: IDataObject = {};
	const options = this.getNodeParameter('requestOptions', i, {}) as IDataObject;
	const key = String(
		options.idempotencyKey ?? this.getNodeParameter('idempotencyKey', i, ''),
	).trim();
	const quote = String(options.quoteId ?? this.getNodeParameter('quoteId', i, '')).trim();
	if (key) headers['Idempotency-Key'] = key;
	if (quote) headers['X-Quote-ID'] = quote;
	return headers;
}

export function pdfPageQuery(
	this: IExecuteFunctions,
	index: number,
	options: IDataObject,
	render: boolean,
): IDataObject {
	const legacyPages = String(this.getNodeParameter('pages', index, '')).trim();
	const pages = String(options.pages ?? legacyPages).trim();
	const rangeStart = Number(options.rangeStart ?? 0);
	const rangeEnd = Number(options.rangeEnd ?? 0);
	const hasRange = rangeStart !== 0 || rangeEnd !== 0;
	const all = render && options.all === true;

	// Older nodes defaulted to page 1 even when users chose a separate range.
	const explicitPages = pages && (options.pages !== undefined || pages !== '1');
	if ((all && hasRange) || (explicitPages && (all || hasRange))) {
		throw new NodeOperationError(this.getNode(), 'Choose pages, a range, or All Pages', {
			itemIndex: index,
		});
	}
	if (all) return { all: true };
	if (hasRange) {
		if (
			!Number.isInteger(rangeStart) ||
			!Number.isInteger(rangeEnd) ||
			rangeStart < 1 ||
			rangeEnd < rangeStart ||
			rangeEnd > 100 ||
			(render && rangeEnd - rangeStart >= 10)
		) {
			throw new NodeOperationError(
				this.getNode(),
				'Enter an ascending page range from 1 to 100. Render up to 10 pages.',
				{ itemIndex: index },
			);
		}
		return { rangeStart, rangeEnd };
	}
	const numbers = (pages || '1').split(',');
	if (
		numbers.length > (render ? 10 : 100) ||
		new Set(numbers).size !== numbers.length ||
		numbers.some((n) => !/^[1-9]\d{0,2}$/.test(n) || Number(n) > 100)
	)
		throw new NodeOperationError(
			this.getNode(),
			'Enter unique, comma-separated pages between 1 and 100. Render up to 10 pages.',
			{ itemIndex: index },
		);
	return { pages: pages || '1' };
}

export async function executeFeature(
	this: IExecuteFunctions,
	resource: string,
	operation: string,
	i: number,
	baseUrl: string,
	projectId: string,
): Promise<INodeExecutionData[]> {
	if (!operations[resource]?.some(([, value]) => value === operation))
		throw new NodeOperationError(this.getNode(), 'Unknown Imazeo operation', { itemIndex: i });
	if (resource === 'project') {
		const context = await readProjectContext.call(this, baseUrl);
		return [{ json: context, pairedItem: { item: i } }];
	}
	const id = this.getNodeParameter('recordId', i, '') as string;
	const body = { ...parseObject(this.getNodeParameter('featureBody', i, '{}')) };
	if (resource === 'credit' || (resource === 'processing' && operation === 'lookup')) {
		const fields = this.getNodeParameter('processingFields', i, {}) as IDataObject;
		for (const name of resource === 'credit' ? ['kind', 'units', 'remote'] : ['kind', 'key']) {
			if (fields[name] !== undefined) body[name] = fields[name];
		}
		if (!creditKinds.includes(String(body.kind)))
			throw new NodeOperationError(this.getNode(), 'Choose a processing kind', { itemIndex: i });
		if (resource === 'credit') {
			body.units ??= 1;
			if (
				typeof body.units !== 'number' ||
				!Number.isInteger(body.units) ||
				body.units < 1 ||
				body.units > (body.kind === 'pdf.render' ? 10 : 1)
			)
				throw new NodeOperationError(
					this.getNode(),
					'Use one unit, or 1 to 10 pages for PDF rendering',
					{ itemIndex: i },
				);
			if (body.remote && body.kind !== 'image.transform' && body.kind !== 'image.to-pdf')
				throw new NodeOperationError(
					this.getNode(),
					'Remote Image applies only to image transformations and image-to-PDF requests',
					{ itemIndex: i },
				);
		} else if (!body.key)
			throw new NodeOperationError(this.getNode(), 'Enter the original idempotency key', {
				itemIndex: i,
			});
	}
	const options = this.getNodeParameter('featureOptions', i, {}) as IDataObject;
	const qs = {
		...parseObject(options.featureQuery ?? (this.getNodeParameter('featureQuery', i, '') || '{}')),
	};
	const headers = requestHeaders.call(this, i);
	let method: IHttpRequestMethods = 'GET';
	let parts: string[];
	let payload: IDataObject | FormData | undefined;
	let binary = false;
	if (resource === 'conversion') {
		parts = ['conversions'];
		if (operation === 'create') {
			method = 'POST';
			const engine = this.getNodeParameter('conversionEngine', i) as string;
			if (!headers['Idempotency-Key'] || !headers['X-Quote-ID'])
				throw new NodeOperationError(
					this.getNode(),
					'Conversion creation requires an idempotency key and quote ID',
					{ itemIndex: i },
				);
			if (!['docx', 'xlsx', 'pptx', 'website'].includes(engine))
				throw new NodeOperationError(this.getNode(), 'Select a supported conversion engine', {
					itemIndex: i,
				});
			parts.push(engine);
			if (engine === 'website') payload = { url: this.getNodeParameter('websiteUrl', i) as string };
			else payload = await fileForm.call(this, i, headers);
		} else if (operation === 'list')
			qs.engine = this.getNodeParameter('conversionEngine', i) as string;
		else if (operation === 'lookup') {
			parts.push('lookup');
			qs.key = String(this.getNodeParameter('idempotencyKey', i, '')).trim();
			if (!qs.key) {
				throw new NodeOperationError(
					this.getNode(),
					'Enter the original conversion idempotency key',
					{ itemIndex: i },
				);
			}
			delete headers['Idempotency-Key'];
		} else if (operation === 'capabilities') parts.push('capabilities');
		else {
			parts.push(id);
			if (operation !== 'get') parts.push(operation);
			if (operation === 'cancel' || operation === 'save') method = 'POST';
			binary = operation === 'download';
		}
	} else if (resource === 'dynamicCode') {
		parts = ['dynamic-codes'];
		if (operation === 'create' || operation === 'update') {
			if (!headers['Idempotency-Key'])
				throw new NodeOperationError(
					this.getNode(),
					'Dynamic QR changes require an idempotency key',
					{ itemIndex: i },
				);
			method = operation === 'create' ? 'POST' : 'PATCH';
			payload = body;
			if (operation === 'update') parts.push(id);
		} else if (operation === 'capabilities') parts.push('capabilities');
		else if (operation !== 'list') {
			parts.push(id);
			if (operation === 'analytics' || operation === 'export') parts.push('analytics');
			if (operation === 'export') {
				parts.push('export');
				binary = true;
			}
		}
	} else if (resource === 'artifact') {
		parts = ['tools', 'artifacts'];
		if (operation === 'save') {
			method = 'POST';
			const fields = this.getNodeParameter('artifactFields', i, {}) as IDataObject;
			payload = await fileForm.call(this, i, headers, { ...body, ...fields });
		} else if (operation !== 'list') {
			parts.push(id);
			if (operation === 'download') {
				parts.push('content');
				binary = true;
			}
			if (operation === 'delete') method = 'DELETE';
		}
	} else if (resource === 'output') {
		parts = operation === 'summary' ? ['outputs', 'summary'] : ['outputs'];
	} else if (resource === 'credit') {
		parts = ['credits', 'quote'];
		method = 'POST';
		payload = body;
	} else {
		parts = ['operations'];
		if (operation === 'lookup') {
			parts.push('lookup');
			method = 'POST';
			payload = body;
		} else {
			parts.push(id);
			if (operation === 'result') {
				parts.push('result');
				binary = true;
			}
		}
	}
	const route =
		method +
		' ' +
		parts.map((part, index) => (index === 1 && part === id ? '{id}' : part)).join('/');
	const allowed = allowedQueries[route] ?? [];
	if (
		Object.entries(qs).some(
			([key, value]) =>
				!allowed.includes(key) || !['string', 'number', 'boolean'].includes(typeof value),
		)
	)
		throw new NodeOperationError(
			this.getNode(),
			'Use only the supported query fields for this operation. Keep private values in the request body.',
			{ itemIndex: i },
		);
	if (payload && !(payload instanceof FormData)) headers['Content-Type'] = 'application/json';
	const response = await imazeoApiRequest.call(
		this,
		method,
		projectPath(baseUrl, projectId, ...parts),
		{
			body: payload,
			qs,
			headers,
			encoding: binary ? 'arraybuffer' : undefined,
			json: !binary,
			timeout: 60_000,
		},
	);
	const type = pickHeader(response.headers, 'content-type') ?? 'application/octet-stream';
	if (binary && !type.includes('application/json'))
		return [
			await prepareBinaryItem.call(
				this,
				i,
				response.body as ArrayBuffer,
				operation === 'export' ? 'qr-scans.csv' : `output.${extensionForContentType(type)}`,
				type,
				{ requestId: pickHeader(response.headers, 'x-request-id') },
			),
		];
	const envelope = (
		binary ? JSON.parse(Buffer.from(response.body as ArrayBuffer).toString('utf8')) : response.body
	) as IDataObject;
	return [{ json: { data: envelope.data, meta: envelope.meta }, pairedItem: { item: i } }];
}

async function fileForm(
	this: IExecuteFunctions,
	i: number,
	headers: IDataObject,
	artifact?: IDataObject,
): Promise<FormData> {
	const file = await getBinaryBuffer.call(
		this,
		i,
		this.getNodeParameter('featureBinaryProperty', i, 'data') as string,
	);
	const form = new FormData();
	let mimeType = file.mimeType;
	if (artifact) {
		const kind = String(artifact.kind ?? '');
		if (!artifactKinds.includes(kind))
			throw new NodeOperationError(this.getNode(), 'Choose a supported artifact kind', {
				itemIndex: i,
			});
		if (kind === 'pdf_protect' || artifact.password) {
			if (
				![
					'pdf_protect',
					'pdf_html',
					'pdf_website',
					'pdf_image',
					'pdf_docx',
					'pdf_xlsx',
					'pdf_pptx',
				].includes(kind)
			)
				throw new NodeOperationError(
					this.getNode(),
					'Only protected or generated PDFs accept a password',
					{ itemIndex: i },
				);
			form.append('password', validatePassword(artifact.password));
		}
		mimeType = String(artifact.contentType || file.mimeType);
		form.append('kind', kind);
		form.append('displayName', String(artifact.displayName || file.fileName));
		form.append('contentType', mimeType);
		if (artifact.sourceImageId) form.append('sourceImageId', String(artifact.sourceImageId));
		if (artifact.requestSnapshot !== undefined)
			form.append('requestSnapshot', JSON.stringify(parseObject(artifact.requestSnapshot)));
	}
	form.append('file', new Blob([new Uint8Array(file.buffer)], { type: mimeType }), file.fileName);
	headers['X-Upload-Length'] = file.buffer.length;
	return form;
}
