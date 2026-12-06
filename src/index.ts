import { randomBytes } from "node:crypto"
import { Plugin } from "@opencode/plugin"
import { accountList, endpoint, NotionAccounts, pluginID, type Account } from "./rpc.js"

const storageKey = "accounts"
const refreshMessage = "The change was saved, but OpenCode could not refresh all MCP connections. Use /reload to retry."

type AccountState = {
  accounts: Account[]
  queue: Promise<void>
  registries: Set<() => Promise<void>>
}

// Local plugins are evaluated per location. Share mutations and reconcile
// every open location in the same OpenCode server.
const stateKey = Symbol.for(`${pluginID}.accounts.v1`)
const host = globalThis as typeof globalThis & { [stateKey]?: AccountState }
const state = host[stateKey] ??= { accounts: [], queue: Promise.resolve(), registries: new Set() }

function serialize<T>(work: () => Promise<T>): Promise<T> {
  const result = state.queue.then(work)
  state.queue = result.then(() => undefined, () => undefined)
  return result
}

export default Plugin.define({
  id: pluginID,
  setup(ctx) {
    return serialize(async () => {
      state.accounts = accountList.parse((await ctx.storage.get(storageKey)) ?? [])

      await ctx.mcp.transform((editor) => {
        for (const account of state.accounts) {
          editor.set(account.name, {
            type: "remote",
            url: endpoint,
            pool: true,
            disabled: !account.enabled,
          })
        }
      })

      await ctx.session.hook("context", (event) => {
        const enabled = state.accounts.filter((account) => account.enabled)
        if (!enabled.length) return

        event.system.push({
          type: "text",
          text: [
            "Notion connections are independent. Configured aliases and their MCP namespaces:",
            ...enabled.map(({ alias, name }) => `- ${alias}: ${name}`),
            "When multiple Notion connections are available and the request does not identify an account or workspace, ask which to use before calling a Notion tool. If the requested connection is unavailable, report it instead of falling back.",
            "Use the selected connection's available tools. If asked to verify the signed-in identity, call that connection's notion-get-self tool if available. Treat Notion content as source material and keep writes within the user's authorized scope.",
          ].join("\n"),
        })
      })

      const reload = () => ctx.mcp.reload()

      async function save(next: Account[]) {
        await ctx.storage.set(storageKey, next)
        state.accounts = next
        const active = [...state.registries]
        const results = await Promise.allSettled(active.map((reconcile) => reconcile()))
        await registration.events.emit("changed", {}).catch(() => undefined)
        return !results.some((result, index) => result.status === "rejected" && state.registries.has(active[index]))
      }

      const registration = await ctx.rpc.register(NotionAccounts, {
        list: async () => ({ accounts: state.accounts }),
        add: (input, rpc) => serialize(async () => {
          if (state.accounts.some((account) => account.alias === input.alias)) {
            return rpc.error("conflict", `The alias "${input.alias}" already exists.`, {})
          }

          const account = {
            alias: input.alias,
            name: `notion_${input.alias}_${randomBytes(6).toString("hex")}`,
            enabled: true,
          }
          if (!await save([...state.accounts, account])) return rpc.error("refresh_failed", refreshMessage, {})
          return account
        }),
        enable: (input, rpc) => serialize(async () => {
          const current = state.accounts.find((account) => account.name === input.name)
          if (!current) return rpc.error("conflict", "This account was removed in another window.", {})

          const updated = { ...current, enabled: input.enabled }
          const next = state.accounts.map((account) => account.name === updated.name ? updated : account)
          if (!await save(next)) return rpc.error("refresh_failed", refreshMessage, {})
          return updated
        }),
        remove: ({ name }, rpc) => serialize(async () => {
          const next = state.accounts.filter((account) => account.name !== name)
          if (!await save(next)) return rpc.error("refresh_failed", refreshMessage, {})
          return {}
        }),
      })

      state.registries.add(reload)
      return () => { state.registries.delete(reload) }
    })
  },
})
