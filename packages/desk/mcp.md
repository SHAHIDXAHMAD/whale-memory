# whale-desk over MCP

Start a local stdio MCP server:

```sh
npx -y -p whale-desk@0.2.0 whale-desk-mcp --data ./my-desk-data
```

Claude Code:

```sh
claude mcp add whale-desk -- npx -y -p whale-desk@0.2.0 whale-desk-mcp
```

Generic client configuration:

```json
{
  "mcpServers": {
    "whale-desk": {
      "command": "npx",
      "args": ["-y", "-p", "whale-desk@0.2.0", "whale-desk-mcp", "--data", "/home/YOUR_NAME/whale-desk-data"]
    }
  }
}
```

The default data directory is `.whale-memory/desk` under the user's home directory.

## Typical flow

1. `desk_status` to read the current plan version.
2. `desk_time_set` to reserve time.
3. `desk_wait` until the slot is `offered`; this does not start a writer.
4. `desk_workspace_create`, or `desk_workspace_list` to inspect existing works.
5. `desk_workspace_read` to obtain text, revision, and version.
6. `desk_workspace_save` to append a revision, or `desk_workspace_set_status` to change status.
7. `desk_time_cancel` to withdraw explicitly.
8. `desk_verify` for read-only evidence verification.

Use an `operationId` only for an identical retry. Different content requires a new ID. `desk_noop` is valid and has no side effects.

## Boundaries

The MCP client receives requested titles and text and may log them. The desk's privacy boundary does not exclude the calling client itself.

This adapter uses a synthetic host identity and local fixture keys to demonstrate the generic protocol and storage behavior. Production identity, consent, independent key custody, backup policy, and long-term key management belong to the host.

The server does not generate works for the model. Entry, writing, and `noop` remain client choices.
