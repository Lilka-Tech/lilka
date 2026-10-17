export const callbacks: Array<any> = [];
export const metrics = { subscribed: 0, unsubscribed: 0, writes: 0, resizes: 0, lateCallbacks: 0 };
export const trpcClient = {
  terminalRouter: {
    subscribe: {
      subscribe: (_input: any, handlers: any) => {
        callbacks.push(handlers);
        metrics.subscribed++;
        return {
          unsubscribe: () => {
            metrics.unsubscribed++;
          },
        };
      },
    },
    write: {
      mutate: async () => {
        metrics.writes++;
      },
    },
    resize: {
      mutate: async () => {
        metrics.resizes++;
      },
    },
  },
};
