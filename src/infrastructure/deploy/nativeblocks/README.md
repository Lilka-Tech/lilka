# Nativeblocks

The coding-agents UI uses the Nativeblocks **Community** edition. The app shell initializes the SDK with:

```ts
NativeblocksManager.initialize({
  edition: {
    type: 'COMMUNITY',
    frameData: new Map([['/home', `${origin}/sdui/frames/home.json`]]),
  },
});
```

Frames are served by the app itself from `src/server/apps/coding-agents/ui/public/sdui/frames/`. No Nativeblocks license or Core API is required at runtime.

For visual authoring with Studio/Core API, use the optional compose stack below and point the CLI at the self-hosted Core API. Keep the license key and S3 credentials outside Git.
