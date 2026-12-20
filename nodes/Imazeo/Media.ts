import type { IDataObject, IExecuteFunctions, INodeExecutionData } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import { mediaRoutes, type Field } from './Contract';
import { applies, fieldName, inputFields, isDirect, selectors, tools } from './MediaProperties';
import {
	getBinaryBuffer,
	imazeoApiRequest,
	pickHeader,
	prepareBinaryItem,
	projectPath,
	extensionForContentType,
	validatePassword,
} from './GenericFunctions';
import { parseObject } from './Features';

function check(condition: unknown, message: string): asserts condition {
	if (!condition) throw new Error(message);
}
function rectangle(coords: unknown[]) {
	const [l, t, r, b] = coords.map(Number);
	return (
		coords.length === 4 &&
		coords.every((v) => typeof v === 'number' && Number.isInteger(v)) &&
		l >= 0 &&
		t >= 0 &&
		l < r &&
		t < b &&
		r <= 1000 &&
		b <= 1000
	);
}
function edits(key: string, raw: unknown) {
	const boxes = key === 'boxes';
	const items: unknown = typeof raw === 'string' ? JSON.parse(raw) : raw;
	check(
		Array.isArray(items) && items.length > 0 && items.length <= (boxes ? 50 : 150),
		boxes ? 'Provide 1 to 50 redaction rectangles' : 'Provide 1 to 150 form changes',
	);
	const seen = new Set<string>();
	const validString = (value: unknown) => typeof value === 'string' && value.length <= 2048;
	for (const entry of items) {
		const row = parseObject(entry);
		if (boxes) {
			check(
				Object.keys(row).length === 5 &&
					Number.isInteger(row.page) &&
					Number(row.page) > 0 &&
					Number(row.page) <= 100 &&
					rectangle([row.left, row.top, row.right, row.bottom]),
				'Check rectangle page and edges from 0 to 1000',
			);
		} else {
			const { name, value } = row;
			check(
				Object.keys(row).length === 2 &&
					typeof name === 'string' &&
					name.length > 0 &&
					name.length <= 1024 &&
					!seen.has(name),
				'Each PDF field must have a unique name and a value',
			);
			check(
				value === null ||
					typeof value === 'boolean' ||
					validString(value) ||
					(Array.isArray(value) &&
						value.length <= 100 &&
						value.every(validString) &&
						new Set(value).size === value.length),
				'Use text, boolean, null or unique text choices for each form value',
			);
			seen.add(name);
		}
	}
	const text = JSON.stringify(items);
	check(
		Buffer.byteLength(text) <= (boxes ? 8192 : 65536),
		'The edit list exceeds the PDF input limit',
	);
	return text;
}

function encode(key: string, field: Field, value: unknown) {
	const message = 'Check the ' + key + ' field for this operation';
	if (key === 'password') return validatePassword(value);
	if (key === 'values' || key === 'boxes') return edits(key, value);
	if (field.type === 'object') return parseObject(value);
	if (field.choices)
		check(
			field.choices.some((choice) => choice === value),
			message,
		);
	if (field.type === 'boolean') {
		check(typeof value === 'boolean', message);
		return value;
	}
	if (field.type === 'number' || field.type === 'integer') {
		check(
			typeof value === 'number' &&
				Number.isFinite(value) &&
				(field.type !== 'integer' || Number.isInteger(value)) &&
				value >= (field.min ?? -Infinity) &&
				value <= (field.max ?? Infinity),
			message,
		);
		return value;
	}
	check(typeof value === 'string' && (!field.required || value.trim()), message);
	if (field.maxLength)
		check(
			(key === 'html' || key === 'css' ? Buffer.byteLength(value) : value.length) <=
				field.maxLength,
			message,
		);
	if (field.pattern) check(new RegExp(field.pattern).test(value), message);
	if (key === 'cropBox')
		check(rectangle(value.split(',').map(Number)), 'Use increasing crop edges between 0 and 1000');
	if (key === 'ranges') {
		const ranges = value.split(',');
		check(
			ranges.length <= 100 &&
				ranges.every((range) => {
					const match = /^([1-9]\d{0,2})(?:[ \t]*-[ \t]*([1-9]\d{0,2}))?$/.exec(range.trim());
					return (
						match &&
						Number(match[1]) <= 100 &&
						(!match[2] || (Number(match[1]) <= Number(match[2]) && Number(match[2]) <= 100))
					);
				}),
			'Use one-based pages and ascending ranges, for example 1-3,5',
		);
	}
	if (key === 'url') {
		let url: URL | undefined;
		try {
			url = new URL(value);
		} catch {
			url = undefined;
		}
		check(
			url && ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password,
			'Enter a public HTTP or HTTPS URL without credentials',
		);
	}
	return value;
}

async function request(this: IExecuteFunctions, i: number, op: string, options: IDataObject) {
	const route = mediaRoutes[tools[op].path];
	const headers: IDataObject = {};
	if (route.processing) {
		if (options.idempotencyKey) headers['Idempotency-Key'] = String(options.idempotencyKey).trim();
		if (options.quoteId) headers['X-Quote-ID'] = String(options.quoteId).trim();
	}
	const qs: IDataObject = {},
		body: IDataObject = {},
		layout: IDataObject = {};
	const choice = selectors[op] ? String(this.getNodeParameter(selectors[op], i)) : '';
	for (const [key, field] of inputFields(route)) {
		if (!applies(op, key, choice)) continue;
		const direct = isDirect(op, key, field);
		const value = direct ? this.getNodeParameter(fieldName(key), i, '') : options[key];
		if (!direct && (value === undefined || value === null || (value === '' && op !== 'metadata')))
			continue;
		if (direct && typeof value === 'string') check(value.trim(), 'Enter a value for ' + key);
		if (route.office && key.startsWith('doc')) {
			const name = key[3].toLowerCase() + key.slice(4);
			layout[name] = encode(name, field, value);
		} else if (Object.prototype.hasOwnProperty.call(route.query, key))
			qs[key] = encode(key, field, value);
		else body[key] = encode(key, field, value);
	}
	if (op === 'metadata')
		check(Object.keys(body).length, 'Add at least one metadata field to update or clear');
	if (!route.multipart) {
		headers['Content-Type'] = 'application/json';
		return { headers, qs, body };
	}
	const form = new FormData();
	if (Object.keys(layout).length) form.append('pdf', JSON.stringify(layout));
	for (const [key, value] of Object.entries(body)) form.append(key, String(value));
	const names =
		op === 'organize'
			? String(this.getNodeParameter('documentInputs', i, 'data'))
					.split(',')
					.map((n) => n.trim())
			: [String(this.getNodeParameter('documentInput', i, 'data'))];
	check(
		names.length <= 10 && names.every(Boolean),
		'Choose one to ten binary fields in source order',
	);
	if (op === 'organize') {
		const entries = String(qs.layout).split(',');
		const sources = new Set([
			1,
			...entries.map((s) => (s.includes('/') ? Number(s.split('/')[0]) : 1)),
		]);
		check(
			entries.length <= 100 &&
				Math.max(...sources) === names.length &&
				sources.size === names.length,
			'Reference every supplemental file in the layout and use up to 100 output pages',
		);
	}
	for (const name of names) {
		const file = await getBinaryBuffer.call(this, i, name);
		form.append(
			'file',
			new Blob([new Uint8Array(file.buffer)], {
				type: route.office ? file.mimeType : 'application/pdf',
			}),
			file.fileName,
		);
	}
	if (op === 'watermark' && choice === 'image') {
		const name = String(this.getNodeParameter('watermarkInput', i, 'watermark'));
		check(name !== names[0], 'Select a separate watermark image field');
		const image = await getBinaryBuffer.call(this, i, name);
		form.append(
			'image',
			new Blob([new Uint8Array(image.buffer)], { type: image.mimeType }),
			image.fileName,
		);
	}
	return { headers, qs, body: form };
}

function decode(value: unknown) {
	check(
		typeof value === 'string' &&
			value.length > 0 &&
			value.length % 4 === 0 &&
			/^[A-Za-z0-9+/]+={0,2}$/.test(value),
		'Invalid base64 media in Imazeo response',
	);
	return Buffer.from(value, 'base64');
}

async function result(
	this: IExecuteFunctions,
	i: number,
	op: string,
	output: string,
	response: Awaited<ReturnType<typeof imazeoApiRequest>>,
): Promise<INodeExecutionData[]> {
	const type = pickHeader(response.headers, 'content-type')?.split(';')[0].trim().toLowerCase();
	const requestId = pickHeader(response.headers, 'x-request-id');
	const file = (
		bytes: Buffer | ArrayBuffer,
		name: string,
		mime: string,
		metadata: IDataObject = {},
	) => prepareBinaryItem.call(this, i, bytes, name, mime, { requestId, ...metadata }, output);
	if (type !== 'application/json') {
		check(
			tools[op].resource !== 'pdfSource' && op !== 'images' && op !== 'split',
			'Expected a structured Imazeo response',
		);
		check(
			(response.body instanceof ArrayBuffer || Buffer.isBuffer(response.body)) &&
				response.body.byteLength > 0,
			'Expected a non-empty media file',
		);
		const mime =
			type ||
			(op === 'text'
				? 'text/plain'
				: op === 'htmlToImage'
					? 'application/octet-stream'
					: 'application/pdf');
		return [
			await file(
				response.body as ArrayBuffer,
				'imazeo-' + op + '.' + extensionForContentType(mime),
				mime,
			),
		];
	}
	const raw = response.body;
	const envelope = parseObject(
		Buffer.isBuffer(raw) || raw instanceof ArrayBuffer
			? Buffer.from(raw as ArrayBuffer).toString('utf8')
			: raw,
	);
	check(envelope.success !== false, 'Imazeo could not process this request');
	const data = parseObject(envelope.data);
	if (op === 'metadataSource' || op === 'formSource')
		return [{ json: { data, meta: envelope.meta }, pairedItem: { item: i } }];
	if (op === 'cropSource' || op === 'redactSource') {
		const { png, ...info } = data;
		return [await file(decode(png), 'page-' + info.pageNumber + '.png', 'image/png', info)];
	}
	if (op === 'split' || op === 'images' || op === 'thumbnails') {
		const rows = data[op === 'split' ? 'parts' : op];
		check(Array.isArray(rows) && rows.length, 'No files returned by Imazeo');
		const items: INodeExecutionData[] = [];
		for (const [index, row] of rows.entries()) {
			const number = index + 1;
			if (op === 'thumbnails') {
				const json = {
					requestId,
					pageNumber: number,
					maxPages: data.maxPages,
					available: row !== null,
				};
				items.push(
					row === null
						? { json, pairedItem: { item: i } }
						: await file(decode(row), 'thumbnail-' + number + '.png', 'image/png', json),
				);
			} else {
				const { pdf, png, ...info } = parseObject(row);
				items.push(
					op === 'split'
						? await file(decode(pdf), 'part-' + number + '.pdf', 'application/pdf', {
								...info,
								part: number,
							})
						: await file(decode(png), 'image-' + number + '.png', 'image/png', {
								...info,
								image: number,
							}),
				);
			}
		}
		return items;
	}
	const { pdf, firstPage, ...info } = data;
	const item = await file(decode(pdf), 'imazeo-' + op + '.pdf', 'application/pdf', info);
	if (firstPage)
		item.binary.preview = await this.helpers.prepareBinaryData(
			decode(firstPage),
			'preview.png',
			'image/png',
		);
	return [item];
}

export async function executeMedia(
	this: IExecuteFunctions,
	i: number,
	op: string,
	base: string,
	project: string,
) {
	const options = this.getNodeParameter('documentOptions', i, {}) as IDataObject;
	const output = String(options.output ?? 'data').trim() || 'data';
	let payload;
	try {
		check(output !== 'preview', 'Choose an output field other than the reserved preview field');
		payload = await request.call(this, i, op, options);
	} catch (error) {
		throw new NodeOperationError(
			this.getNode(),
			error instanceof SyntaxError
				? 'Check the JSON input for this operation'
				: (error as Error).message,
			{ itemIndex: i },
		);
	}
	const response = await imazeoApiRequest.call(
		this,
		'POST',
		projectPath(base, project, ...tools[op].path.split('/')),
		{ ...payload, encoding: 'arraybuffer', json: false, timeout: 120000 },
	);
	return result.call(this, i, op, output, response);
}
