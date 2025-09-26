export class Agent<TConfig = unknown> {
  public readonly config: TConfig;

  constructor(config: TConfig) {
    this.config = config;
  }

  async run() {
    return {
      finalOutput: 'mock-output',
      trace: []
    };
  }
}

export const run = async () => ({
  finalOutput: 'mock-output',
  trace: []
});
