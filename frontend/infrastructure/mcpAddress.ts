/* The online MCP server's address (docs/mcp-online.md), for `/mcp` to hand out.
   Blank where no such server runs: the page then describes only the version
   people run on their own computer. */
export const MCP_ADDRESS = (process.env.NEXT_PUBLIC_MCP_URL || "").trim();
