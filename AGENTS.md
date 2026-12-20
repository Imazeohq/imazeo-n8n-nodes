# Imazeo n8n node

This package is an independent n8n community integration for the Imazeo v1 project-key API. Use the reviewed OpenAPI document and controller behavior for technical changes. Keep the package usable without a sibling checkout or SDK runtime dependency.

- Keep the node name `imazeo`, credential name `imazeoApi` and existing saved workflow keys compatible. Test changes after normalization by `NodeHelpers.getNodeParameters`.
- Use authenticated n8n HTTP helpers, HTTPS and disabled redirects. Keep fields containing credentials or private inputs out of query strings and logs.
- Update the contract generator, operation registry, request and result handling together. Regenerate `Contract.ts` and `test/routes.json` through [the contributor workflow](CONTRIBUTING.md).
- Keep the light and dark icons in the node and credential directories. Include inactive, credential-free examples and describe their project effects.
- Run type checking, lint, tests, build and packaging checks. Publishing requires separate authorization through the Publish workflow.
