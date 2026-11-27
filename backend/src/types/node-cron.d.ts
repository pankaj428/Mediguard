declare module 'node-cron' {
  export function schedule(
    expression: string,
    func: () => void,
    options?: { scheduled?: boolean; timezone?: string }
  ): { stop: () => void; start: () => void };
}
