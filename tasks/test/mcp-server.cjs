// An MCP server run as a program, with one tool: what Pi runs for a person, as it would Memento.
require("node:readline")
	.createInterface({ input: process.stdin })
	.on("line", (line) => {
		const { id, method, params } = JSON.parse(line);
		if (id === undefined) return;
		const result =
			method === "initialize"
				? {
						protocolVersion: params.protocolVersion,
						capabilities: { tools: {} },
						serverInfo: { name: "notes", version: "1" },
					}
				: method === "tools/list"
					? { tools: [{ name: "recall", description: "What is remembered.", inputSchema: { type: "object" } }] }
					: method === "tools/call"
						? { content: [{ type: "text", text: "the remembered thing" }] }
						: {};
		console.log(JSON.stringify({ jsonrpc: "2.0", id, result }));
	});
