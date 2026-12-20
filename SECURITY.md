# Security

[Report vulnerabilities privately](https://github.com/Imazeohq/imazeo-n8n-nodes/security/advisories/new). Include the node version, n8n version, affected operation and reproduction steps with synthetic inputs. Exclude API keys, document passwords, customer documents and execution exports containing sensitive data.

## Credentials and workflows

- Store the project key in **Imazeo API** credentials. Use the trusted Imazeo HTTPS origin. Review credential access before sharing a workflow.
- Rotate exposed keys in the [customer portal](https://app.imazeo.com/) and update n8n credentials.
- Treat literal node parameters, pinned data and saved executions as potential copies of private information. Password masking only affects the editor. Use trusted expressions and review retained data before sharing an export.
- Inspect imported workflows before execution. Requests can use credits, store originals, change QR destinations or delete project records. Use a separate project for testing when possible.

The node sends the selected files and parameters to Imazeo. Review [authentication guidance](https://imazeo.com/docs/authentication/) and the [service privacy notice](https://imazeo.com/legal/privacy/) when designing workflows.
