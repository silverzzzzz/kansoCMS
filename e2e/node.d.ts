// The e2e program has no @types/node (it would leak into the browser-facing
// packages), so declare the little of Node it uses.
declare module 'node:child_process' {
  export function execFileSync(
    file: string,
    args: readonly string[],
    options: { encoding: 'utf8' },
  ): string
}

declare module 'node:fs' {
  export function existsSync(path: string): boolean
}

declare module 'node:net' {
  export type AddressInfo = { address: string; family: string; port: number }
}

declare module 'node:http' {
  import type { AddressInfo } from 'node:net'
  export interface ServerResponse {
    writeHead(status: number, headers: Record<string, string>): void
    end(body?: string): void
  }
  export interface Server {
    listen(port: number, host: string, callback: () => void): void
    address(): AddressInfo | string | null
    close(): void
  }
  export function createServer(
    handler: (request: unknown, response: ServerResponse) => void,
  ): Server
}

declare const process: { execPath: string; env: Record<string, string | undefined> }
