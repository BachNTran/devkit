# An agent working through MCP

How an LLM agent picks up a work item, learns the design, changes code, proves it and reports - without being able to approve.

<a id="agent"></a>
## Agent

Any MCP client, identified as `agent:<name>` in threads.

<a id="q"></a>
## Open questions

`devkit_work_open_questions` - anything waiting on me or on a human?

<a id="item"></a>
## Read work item

`devkit_work_get { id }` - the item and its focused thread.

<a id="mod"></a>
## Learn the module

`devkit_get_module { module }` - interfaces, requirements, tests, status.

<a id="view"></a>
## Read design facet

`devkit_get_facet { module, facet }` - authored intent (e.g. runtime) before writing code.

<a id="code"></a>
## Change files

Edit code/tests in the module dir with normal tools; update a facet with `devkit_upsert_facet` if the design changed.

<a id="check"></a>
## Validate

`devkit_validate` - fix any error you introduced.

<a id="verify"></a>
## Verify

`devkit_verify { module }` - unchanged envs are skipped; failures return the output tail.

<a id="post"></a>
## Report in thread

`devkit_work_post { id, from, kind: note|question, text }`.

<a id="approve"></a>
## Approve (refused)

`devkit_approve` refuses unless `by` starts with `human:`. Ask in the thread instead.

<a id="human"></a>
## Human reviewer

Approves in the viewer or with `devkit approve`.

<a id="core"></a>
## Engine core

Every call rebuilds the model from disk.
