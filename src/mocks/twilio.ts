class VoiceResponse {
  private readonly instructions: string[] = [];

  connect() {
    return {
      stream: ({ url }: { url: string }) => {
        this.instructions.push(`stream:${url}`);
      }
    };
  }

  toString() {
    return `<Response>${this.instructions.map((value) => `<Stream>${value}</Stream>`).join('')}</Response>`;
  }
}

const validateRequest = () => true;

function twilioClient() {
  return {
    calls: {
      async create() {
        return { sid: 'mock-call-sid' };
      },
      async update() {
        return { status: 'completed' };
      }
    }
  };
}

export default Object.assign(twilioClient, {
  twiml: {
    VoiceResponse
  },
  validateRequest
});
