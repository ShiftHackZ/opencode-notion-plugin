import {
  Command,
  Plugin,
  SettingsPage,
  usePlugin,
  type Context,
} from "@opencode/plugin/gui";
import { createResource, createSignal, For, onCleanup, Show } from "solid-js";
import {
  aliasHint,
  aliasPattern,
  NotionAccounts,
  type Account,
} from "./rpc.js";
import { NotionSignIn } from "./sign-in.js";
import logo from "./notion.svg?raw";

const settingsID = "notion-accounts";
const title = "Notion";
const statusLabels = {
  connected: "Connected",
  disabled: "Disabled",
  failed: "Connection failed",
  needs_auth: "Sign-in required",
  pending: "Connecting…",
};

async function loadView(ctx: Context) {
  const [{ accounts }, { data }] = await Promise.all([
    ctx.client.rpc(NotionAccounts).list({}),
    ctx.client.mcp.list(),
  ]);
  return {
    accounts,
    servers: new Map(data.map((server) => [server.name, server])),
  };
}

const viewCache = new WeakMap<Context, Awaited<ReturnType<typeof loadView>>>();

function NotionSettings() {
  const ctx = usePlugin();
  const ui = ctx.ui;
  const rpc = () => ctx.client.rpc(NotionAccounts);
  const [alias, setAlias] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  const [view, { refetch }] = createResource(
    async () => {
      const result = await loadView(ctx);
      viewCache.set(ctx, result);
      return result;
    },
    { initialValue: viewCache.get(ctx) },
  );

  const events = new AbortController();
  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  const scheduleRefresh = () => {
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      refreshTimer = undefined;
      void refetch();
    }, 250);
  };
  const unsubscribe = rpc().events.on("changed", scheduleRefresh);
  onCleanup(() => {
    unsubscribe();
    events.abort();
    if (refreshTimer) clearTimeout(refreshTimer);
  });
  void (async () => {
    for await (const event of ctx.client.event.subscribe({
      types: ["mcp.status.changed", "credential.updated"],
      signal: events.signal,
    })) {
      if (
        event.type === "mcp.status.changed" ||
        event.type === "credential.updated"
      )
        scheduleRefresh();
    }
  })().catch(() => {
    /* Manual refresh is available if the stream ends. */
  });

  async function run(action: () => Promise<unknown>, failure: string) {
    if (busy()) return;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (cause) {
      const message =
        cause && typeof cause === "object" && "message" in cause
          ? cause.message
          : undefined;
      setError(typeof message === "string" ? `${failure} ${message}` : failure);
    } finally {
      void refetch();
      setBusy(false);
    }
  }

  function add() {
    const value = alias().trim().toLowerCase();
    if (!aliasPattern.test(value)) {
      setError(aliasHint);
      return;
    }
    void run(async () => {
      await rpc().add({ alias: value });
      setAlias("");
    }, "Could not add the Notion account.");
  }

  async function signOut(integrationID: string) {
    const client = ctx.client;
    const { data } = await client.integration.get({ integrationID });
    for (const connection of data.connections) {
      if (connection.type === "credential") {
        await client.credential.remove({ credentialID: connection.id });
      }
    }
  }

  async function remove(account: Account) {
    const confirmed = await ctx.dialogs.confirm({
      title: `Remove ${account.alias}?`,
      description:
        "This removes the connection and its saved sign-in from OpenCode.",
      confirm: "Remove",
      danger: true,
    });
    if (!confirmed) return;
    await run(async () => {
      const { data } = await ctx.client.mcp.list();
      const integrationID = data.find(
        (server) => server.name === account.name,
      )?.integrationID;
      if (integrationID) await signOut(integrationID);
      await rpc().remove({ name: account.name });
    }, "Could not remove the Notion account.");
  }

  function signIn(account: Account, integrationID: string) {
    ctx.dialogs.open((dialog) => (
      <NotionSignIn
        alias={account.alias}
        integrationID={integrationID}
        onDone={() => {
          void refetch();
          dialog.close();
        }}
      />
    ));
  }

  return (
    <ui.SettingsLayout
      title={title}
      description="Connect each Notion account or workspace separately, then use its alias in chat."
      actions={<ui.Button onClick={() => void refetch()}>Refresh</ui.Button>}
    >
      <ui.SettingsSection title="Add an account">
        <ui.SettingsRow id="add" title="Account alias" description={aliasHint}>
          <ui.TextInput
            label="Account alias"
            placeholder="e.g. work"
            value={alias()}
            onInput={setAlias}
            onSubmit={add}
            disabled={busy()}
          />
        </ui.SettingsRow>
        <ui.SettingsRow
          title="Save connection"
          description="Choose the corresponding account and workspace when you sign in."
        >
          <ui.Button
            variant="contrast"
            onClick={add}
            disabled={busy() || !alias().trim()}
          >
            Add account
          </ui.Button>
        </ui.SettingsRow>
      </ui.SettingsSection>

      <Show when={error() || view.error}>
        <p role="alert">
          {error() || "Could not load Notion accounts. Refresh to try again."}
        </p>
      </Show>
      <Show when={!view.error && view()}>
        {(data) => (
          <ui.SettingsSection
            title="Connections"
            footer="For example: “Using Notion work, find the engineering handbook.”"
          >
            <Show when={data().accounts.length === 0}>
              <p>No Notion accounts added yet.</p>
            </Show>
            <For each={data().accounts}>
              {(account) => {
                const server = () => data().servers.get(account.name);
                const state = () =>
                  server()?.status.status ??
                  (account.enabled ? "pending" : "disabled");
                const integrationID = () => server()?.integrationID;
                return (
                  <ui.SettingsRow
                    title={`${account.alias} · ${statusLabels[state()]}`}
                    description={`MCP: ${account.name}`}
                  >
                    <ui.Menu
                      label={`Manage ${account.alias}`}
                      disabled={busy()}
                      items={[
                        {
                          label: "Sign in",
                          disabled:
                            !integrationID() ||
                            !account.enabled ||
                            state() === "connected",
                          onSelect: () => {
                            const id = integrationID();
                            if (id) signIn(account, id);
                          },
                        },
                        {
                          label: "Sign out",
                          disabled: !integrationID(),
                          onSelect: () => {
                            const id = integrationID();
                            if (id)
                              void run(
                                () => signOut(id),
                                "Could not sign out of Notion.",
                              );
                          },
                        },
                        {
                          label: account.enabled ? "Disable" : "Enable",
                          onSelect: () =>
                            void run(
                              () =>
                                rpc().enable({
                                  name: account.name,
                                  enabled: !account.enabled,
                                }),
                              "Could not change the account’s availability.",
                            ),
                        },
                        {
                          label: "Remove…",
                          onSelect: () => void remove(account),
                        },
                      ]}
                    />
                  </ui.SettingsRow>
                );
              }}
            </For>
          </ui.SettingsSection>
        )}
      </Show>
    </ui.SettingsLayout>
  );
}

export default Plugin.define({
  icons: { logo },
  setup(ctx) {
    ctx.add(SettingsPage, {
      id: settingsID,
      icon: ctx.icons.logo,
      title,
      entries: [
        {
          id: "add",
          title: "Add a Notion account",
          keywords: "notion workspace oauth mcp",
        },
      ],
      render: () => <NotionSettings />,
    });
    ctx.add(Command, {
      id: "accounts",
      title,
      keywords: "manage notion accounts workspace oauth mcp",
      run: () => ctx.layout.settings(settingsID),
    });
  },
});
