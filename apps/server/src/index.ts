import { app } from './app.ts'
import type { Bindings } from './env.ts'
import { runDaily } from './scheduled.ts'

// Compile-time guard: the hand-mirrored `Bindings` (env.ts) and the generated
// `Env` (worker-configuration.d.ts) must be mutually assignable. Adding a
// binding to wrangler.jsonc without updating env.ts fails `pnpm typecheck`.
type MutuallyAssignable<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never
const _bindingsMatchEnv: MutuallyAssignable<Bindings, Env> = true

export default {
  fetch: app.fetch,
  // Awaited, not handed to `waitUntil`: the update check waits a few minutes before it
  // asks, and a Cron Trigger invocation may run for 15 minutes while its handler is pending.
  async scheduled(controller, env) {
    // A run started by hand (`/cdn-cgi/handler/scheduled` in development) names no cron
    // expression: there is no crowd of sites to spread out, so it does not wait.
    await runDaily(env, new Date(), controller.cron ? {} : { wait: async () => {} })
  },
} satisfies ExportedHandler<Env>
