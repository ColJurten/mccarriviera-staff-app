export const appLock = {
  supported: false,
  async lock(): Promise<void> {
    throw new Error('Native app lock not implemented');
  },
} as const;
