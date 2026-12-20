import type { INodeProperties, INodePropertyOptions, IDisplayOptions } from 'n8n-workflow';
import { mediaRoutes, officeLayout, type Field, type Route } from './Contract';

type Tool = { resource: string; name: string; path: string; action: string };

function pdf(name: string, path: string, action: string, resource = 'pdf'): Tool {
	return { resource, name, path: 'tools/pdf/' + path, action };
}

export const tools: Record<string, Tool> = {
	compress: pdf('Compress', 'compress', 'Compress a PDF'),
	archive: pdf('Convert to PDF/A', 'pdfa', 'Convert a PDF to PDF/A'),
	images: pdf('Extract Images', 'images', 'Extract embedded images from a PDF'),
	text: pdf('Extract Text', 'text', 'Extract text from a PDF'),
	flatten: pdf('Flatten', 'flatten', 'Flatten PDF forms or annotations'),
	organize: pdf('Organize Pages', 'organize', 'Reorder and rotate pages from PDF files'),
	ocr: pdf('Recognize Text (OCR)', 'ocr', 'Make a scanned PDF searchable'),
	repair: pdf('Repair', 'repair', 'Repair a PDF'),
	split: pdf('Split', 'split', 'Split a PDF by page or range'),
	pageNumbers: pdf('Add Page Numbers', 'page-numbers', 'Add page numbers to a PDF', 'pdfEdit'),
	watermark: pdf('Add Watermark', 'watermark', 'Watermark a PDF with text or an image', 'pdfEdit'),
	crop: pdf('Crop Pages', 'crop', 'Crop PDF pages', 'pdfEdit'),
	metadata: pdf('Edit Metadata', 'metadata', 'Update or clear PDF metadata', 'pdfEdit'),
	formFields: pdf('Fill Form', 'form-fields', 'Update editable PDF form fields', 'pdfEdit'),
	protect: pdf('Protect', 'protect', 'Protect a PDF with a password', 'pdfEdit'),
	redact: pdf('Redact', 'redact', 'Redact selected rectangles in a PDF', 'pdfEdit'),
	resize: pdf('Resize Pages', 'resize', 'Resize PDF pages', 'pdfEdit'),
	unlock: pdf('Unlock', 'unlock', 'Unlock a PDF using its password', 'pdfEdit'),
	cropSource: pdf('Crop Preview', 'crop/source', 'Get a page image for cropping', 'pdfSource'),
	formSource: pdf(
		'Get Form Fields',
		'form-fields/source',
		'Read PDF form fields and choices',
		'pdfSource',
	),
	metadataSource: pdf('Get Metadata', 'metadata/source', 'Read PDF metadata', 'pdfSource'),
	thumbnails: pdf('Get Thumbnails', 'organize/thumbnails', 'Get PDF page thumbnails', 'pdfSource'),
	redactSource: pdf(
		'Redaction Preview',
		'redact/source',
		'Get a page image for redaction',
		'pdfSource',
	),
	docxToPdf: pdf('From DOCX', 'docx-to-pdf', 'Convert a Word document to PDF', 'createPdf'),
	htmlToPdf: pdf('From HTML', 'html-to-pdf', 'Convert HTML and CSS to PDF', 'createPdf'),
	imageToPdf: {
		resource: 'createPdf',
		name: 'From Image',
		path: 'transforms/pdf',
		action: 'Convert a project image or public URL to PDF',
	},
	pptxToPdf: pdf(
		'From PPTX',
		'pptx-to-pdf',
		'Convert a PowerPoint presentation to PDF',
		'createPdf',
	),
	websiteToPdf: pdf(
		'From Website',
		'website-to-pdf',
		'Convert a public website to PDF',
		'createPdf',
	),
	xlsxToPdf: pdf('From XLSX', 'xlsx-to-pdf', 'Convert an Excel workbook to PDF', 'createPdf'),
	htmlToImage: {
		resource: 'conversion',
		name: 'HTML to Image',
		path: 'tools/html/capture',
		action: 'Render HTML and CSS as an image',
	},
};

export function mediaOperations(resource: string): INodePropertyOptions[] {
	return Object.entries(tools)
		.filter(([, tool]) => tool.resource === resource)
		.map(([value, { name, action }]) => ({ name, value, action }));
}

const titles: Record<string, string> = {
	html: 'HTML',
	css: 'CSS',
	url: 'Public URL',
	imageId: 'Image ID',
	type: 'Watermark Type',
	text: 'Watermark Text',
	boxes: 'Redaction Rectangles',
	values: 'Form Changes',
	cropBox: 'Crop Box',
	layout: 'Page Layout',
	preview: 'Include Page Preview',
	capture: 'Capture Settings',
	transform: 'Image Transform',
	marginTop: 'Top Margin (mm)',
	marginBottom: 'Bottom Margin (mm)',
	marginLeft: 'Left Margin (mm)',
	marginRight: 'Right Margin (mm)',
	opacity: 'Opacity (%)',
	rotation: 'Rotation (Degrees)',
	widthMm: 'Width (mm)',
	heightMm: 'Height (mm)',
	cssMedia: 'CSS Media',
	part: 'PDF/A Part',
	ranges: 'Page Ranges',
	password: 'PDF Password',
	applyWordChrome: 'Apply Word Chrome',
	unwrapSdt: 'Unwrap SDT',
	collapseMcAlternate: 'Collapse MC Alternate',
	javascriptEnabled: 'Enable JavaScript',
};
const hints: Record<string, string> = {
	html: 'HTML markup with inline CSS and embedded data images. External resources and scripts are unavailable.',
	css: 'Styles for the HTML document',
	capture: 'JSON object with capture mode and viewport settings. Omit for paginated output.',
	transform: 'JSON object with image options such as width, height and fit',
	preview: 'Whether to return the PDF and an available PNG page preview in separate binary fields',
	password:
		'Use an expression from a trusted source. Literal values are stored in the workflow. Maximum 127 UTF-8 bytes.',
	boxes:
		'JSON array of up to 50 rectangles. Use page, left, top, right and bottom. Coordinates run from 0 to 1000 from the displayed top left.',
	values: 'JSON array of name and value pairs. Use PDF Source to find editable fields and choices.',
	layout:
		'Enter page:rotation in output order. For example, 3:0,2/1:90 takes page three then rotates the first page of the second file clockwise.',
	cropBox:
		'Left, top, right and bottom edges in thousandths of the displayed page, for example 50,100,950,900. Use Redact to remove sensitive content.',
	ranges: 'One-based pages or inclusive ranges, for example 1-3,5',
	text: 'Single line of Latin text, up to 120 characters',
	url: 'Public HTTP or HTTPS URL accessible to Imazeo',
	page: 'One-based page number',
};

export function fieldName(key: string) {
	return 'doc' + key[0].toUpperCase() + key.slice(1);
}
export function isDirect(op: string, key: string, field: Field) {
	return (
		field.required ||
		(op === 'watermark' && key === 'text') ||
		(op === 'resize' && ['heightMm', 'widthMm'].includes(key)) ||
		(op === 'split' && key === 'ranges') ||
		(op === 'imageToPdf' && ['imageId', 'url'].includes(key))
	);
}
export function inputFields(route: Route) {
	return Object.entries({
		...route.query,
		...route.body,
		...(route.office
			? Object.fromEntries(
					Object.entries(officeLayout).map(([key, value]) => [fieldName(key), value]),
				)
			: {}),
	});
}

function property(key: string, rule: Field): INodeProperties {
	const office = key.startsWith('doc');
	const field = office ? key[3].toLowerCase() + key.slice(4) : key;
	const name =
		titles[field] ?? (field[0].toUpperCase() + field.slice(1)).replace(/([a-z])([A-Z])/g, '$1 $2');
	const initial = rule.initial ?? '';
	const result: INodeProperties = {
		displayName: (office ? 'PDF Output - ' : '') + name,
		name: key,
		type: 'string',
		default: initial,
		description: hints[field],
	};
	if (rule.choices) {
		result.type = 'options';
		result.options = rule.choices
			.map((value) => ({
				name:
					({ eng: 'English', spa: 'Spanish', fra: 'French' } as Record<string, string>)[value] ??
					String(value)
						.replace(/([a-z])([A-Z])/g, '$1 $2')
						.replace(/(^|[- ])\w/g, (c) => c.toUpperCase())
						.replace(/-/g, ' '),
				value,
			}))
			.sort((a, b) => a.name.localeCompare(b.name));
		result.default = rule.initial ?? rule.choices[0];
	} else if (rule.type === 'boolean') {
		result.type = 'boolean';
		result.default = rule.initial ?? false;
		result.description ??= 'Whether to enable ' + name;
	} else if (['integer', 'number'].includes(rule.type)) {
		result.type = 'number';
		result.default = rule.initial ?? rule.min ?? 0;
		result.typeOptions = { minValue: rule.min, maxValue: rule.max };
		if (['scale', 'widthMm', 'heightMm'].includes(field) || field.startsWith('margin'))
			result.typeOptions.numberPrecision = 2;
	} else if (rule.type === 'object' || ['values', 'boxes'].includes(field)) {
		result.type = 'json';
		result.default = rule.type === 'object' ? '{}' : '[]';
	} else if (field === 'password') result.typeOptions = { password: true };
	else if (['html', 'css'].includes(field)) result.typeOptions = { rows: 6 };
	else if (['author', 'title', 'subject', 'keywords'].includes(field))
		result.description =
			'Leave this added option empty to clear the field. Omit the option to keep its current value.';
	return result;
}

export function applies(op: string, key: string, choice: string) {
	if (op === 'watermark') {
		if (key === 'size') return choice === 'image';
		if (['text', 'font', 'color', 'fontSize'].includes(key)) return choice === 'text';
	}
	if (op === 'resize') {
		if (['widthMm', 'heightMm'].includes(key)) return choice === 'custom';
		if (key === 'orientation') return choice !== 'custom';
	}
	if (op === 'split' && key === 'ranges') return choice === 'ranges';
	if (op === 'imageToPdf' && ['imageId', 'url'].includes(key)) return key === choice;
	return true;
}

export const selectors: Record<string, string> = {
	watermark: 'docType',
	resize: 'docPageSize',
	split: 'docSplitMode',
	imageToPdf: 'docSource',
};
const choices: Record<string, string[]> = {
	watermark: ['text', 'image'],
	resize: ['A4', 'Letter', 'custom'],
	split: ['ranges', 'pages'],
	imageToPdf: ['imageId', 'url'],
};

function mediaFields([op, tool]: [string, Tool]): INodeProperties[] {
	const route = mediaRoutes[tool.path];
	const show = { resource: [tool.resource], operation: [op] };
	const props: INodeProperties[] = [];
	const options: INodeProperties[] = [];
	const direct = (p: INodeProperties, extra: IDisplayOptions['show'] = {}) =>
		props.push({ ...p, required: true, displayOptions: { show: { ...show, ...extra } } });
	if (route.multipart)
		direct(
			op === 'organize'
				? {
						displayName: 'Input Binary Fields',
						name: 'documentInputs',
						type: 'string',
						default: 'data',
						description:
							'Comma-separated names of up to ten PDF fields on the same item, in source order',
					}
				: {
						displayName: 'Input Binary Field',
						name: 'documentInput',
						type: 'string',
						default: 'data',
						description: 'Name of the incoming binary field containing the source file',
					},
		);
	if (op === 'imageToPdf')
		direct({
			displayName: 'Source',
			name: 'docSource',
			type: 'options',
			default: 'imageId',
			options: [
				{ name: 'Image ID', value: 'imageId' },
				{ name: 'Public URL', value: 'url' },
			],
		});
	for (const [key, field] of inputFields(route)) {
		const control = property(key, field);
		const visible = choices[op]?.filter((v) => applies(op, key, v));
		const conditional = visible && visible.length !== choices[op].length;
		if (isDirect(op, key, field)) {
			control.name = fieldName(key);
			direct(control, conditional ? { [selectors[op]]: visible } : {});
		} else {
			if (conditional) control.displayOptions = { show: { ['/' + selectors[op]]: visible } };
			options.push(control);
		}
	}
	if (op === 'watermark')
		direct(
			{
				displayName: 'Watermark Binary Field',
				name: 'watermarkInput',
				type: 'string',
				default: 'watermark',
				description: 'A PNG, JPEG or WebP image on this input item',
			},
			{ docType: ['image'] },
		);
	if (!['formSource', 'metadataSource'].includes(op))
		options.push({
			displayName: 'Output Binary Field',
			name: 'output',
			type: 'string',
			default: 'data',
			description: 'Binary field to receive each file. PDF previews also use the preview field.',
		});
	if (route.processing)
		options.push(
			{
				displayName: 'Idempotency Key',
				name: 'idempotencyKey',
				type: 'string',
				default: '',
				description: 'A UUID v4 used only for this exact request',
			},
			{
				displayName: 'Quote ID',
				name: 'quoteId',
				type: 'string',
				default: '',
				description: 'An unexpired quote for this operation and project',
			},
		);
	if (options.length)
		props.push({
			displayName: 'Additional Options',
			name: 'documentOptions',
			type: 'collection',
			default: {},
			placeholder: 'Add Option',
			displayOptions: { show },
			options: options.sort((a, b) => a.displayName.localeCompare(b.displayName)),
		});
	return props;
}

export const mediaProperties: INodeProperties[] = [
	...['createPdf', 'pdfEdit', 'pdfSource'].map((resource): INodeProperties => {
		const options = mediaOperations(resource);
		return {
			displayName: 'Operation',
			name: 'operation',
			type: 'options',
			noDataExpression: true,
			displayOptions: { show: { resource: [resource] } },
			options,
			default: String(options[0].value),
		};
	}),
	...Object.entries(tools).flatMap(mediaFields),
];
