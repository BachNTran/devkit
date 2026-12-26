# Overview

The parts of the extension and the one door they share to the hub.

<a id="glue"></a>
## Extension glue

Registers the views, the status bar and the commands, keeps the model, attention and agents from the hub,
and follows the SSE stream; on a drop it reconnects with backoff and reloads.

<a id="tree"></a>
## Modules and agents

Repo, then its modules nested as in the model, with the status icon and the dev kit / content mark. Also
maps the active file to its module and a line to the block whose source names it.

<a id="panel"></a>
## Module panel

One facet as a small diagram, the module's doc under it; a raised block shows its text and opens its source.
All model text is escaped; the page runs only its own script.

<a id="chat"></a>
## Chat view

The director's thread or an agent's; messages are drawn with `textContent`, so none can become markup.

<a id="client"></a>
## HTTP client

fetch only, so it runs in a Node and a browser extension host. Has no approval call.

<a id="browser"></a>
## Hub page (approve)

"Approve" opens the module on the hub, which asks for the passcode (WAY-23). The extension never approves.
