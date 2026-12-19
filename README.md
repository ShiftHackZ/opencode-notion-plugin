# OpenCode Notion Plugin

Connect multiple Notion accounts or workspaces to OpenCode Desktop. Each
connection has its own alias, tool namespace, and OAuth sign-in through
[Notion’s official hosted MCP server](https://developers.notion.com/guides/mcp/get-started-with-mcp)
at `https://mcp.notion.com/mcp`.

## Quick install

For OpenCode Desktop 2.6.4, install the Rune version from [npm](https://www.npmjs.com/package/@morozinc/opencode-notion-plugin):

```sh
opencode plugin add @morozinc/opencode-notion-plugin@0.2.0
```

Enable **Notion** when prompted. It uses `server-write` for account RPCs and
OpenCode’s built-in sign-in and credential management.

## Build from source

Desktop loads the Rune source in `gui/` directly.

```sh
cd opencode-notion-plugin
npm ci
npm run build
```

Append the absolute path to this directory to `plugins` in your global
`~/.config/opencode/opencode.json(c)` (or `$XDG_CONFIG_HOME/opencode/opencode.json(c)`).
Keep your existing plugin entries.

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["/absolute/path/to/opencode-notion-plugin"],
}
```

## Usage

1. Select OpenCode Desktop’s own server. Open **Settings > Notion** or choose
   **Notion** from the command palette.
2. Enter an alias such as `personal` and select **Add account**. Choose
   **Manage > Sign in** and select the intended user and workspace in Notion.
   If the callback page fails to load, paste its full URL into the sign-in
   dialog and select **Complete sign-in**.
3. Use the alias in chat: “Using Notion personal, find my reading list.”

![Notion settings with the form for adding an account alias](docs/screenshots/add-account.png)

Use a different alias for each identity. The label itself doesn’t verify who
signed in. Ask OpenCode to check the connected user and workspace, and it can
call Notion’s `notion-get-self` tool when available.

**Disable** hides the connection’s tools and keeps the sign-in. **Sign out**
clears the local credential. **Remove** deletes both the connection and its
local credential. You can also see the connections under `/mcps`. Revoke
access from Notion’s connection settings if you no longer need it.

OpenCode stores and refreshes OAuth credentials. The plugin keeps the alias,
MCP server name, and enabled state. The tools you get depend on your Notion
plan and workspace permissions.

## License and credits

[MIT License](LICENSE). Developed by [Moroz Inc.](https://moroz.cc).

Logo from [Simple Icons](https://simpleicons.org/).

This project is not affiliated with OpenCode or Anomaly.
