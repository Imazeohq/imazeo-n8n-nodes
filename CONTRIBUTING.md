# Contributing

Use the Node.js LTS release used by CI and the repository lockfile. The node relies on n8n's workflow interfaces and authenticated HTTP helpers. It has no Imazeo SDK runtime dependency.

## Check a change

With the locked development dependencies available, run these commands from the repository root.

~~~sh
npm run typecheck
npm run lint
npm test
npm run build
npm pack --dry-run --ignore-scripts
~~~

The offline tests normalize parameters with n8n, intercept HTTP requests and verify the route, method, field placement, required headers and linked outputs. Use synthetic inputs. Keep credentials and private execution data out of fixtures.

## Update the API contract

Maintainers regenerate the editor settings and request fixtures from the full reviewed backend OpenAPI export, including `OfficePdfLayoutDto`. Keep the export outside the repository. Pass its path in place of `contract.json`.

~~~sh
npm run contract -- contract.json --check
~~~

To refresh them, omit `--check`. Inspect the changes to `nodes/Imazeo/Contract.ts` and `test/routes.json`. Check conditional fields and error behavior against the corresponding API operations. The node loads the generated TypeScript locally. It never downloads a schema at runtime.

For changes to document processing, update `MediaProperties.ts` and `Media.ts`. For changes to existing controls, test saved parameters as well as new workflows. Check that binary fields keep their source item, JSON envelopes preserve metadata and multipart uploads include each file exactly once.

## Distribution

The [Publish workflow](https://github.com/Imazeohq/imazeo-n8n-nodes/actions/workflows/publish.yml) runs the shared CI checks before the npm and JSR jobs. Keep the Git tag and package version aligned. npm distributes the compiled n8n package. JSR publishes the TypeScript entry points from a separate staging directory. Review both package contents and the workflow examples before publishing.
