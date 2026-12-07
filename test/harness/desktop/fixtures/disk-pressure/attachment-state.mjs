/** Fail closed: stopping hdiutil does not prove its daemon stopped attaching. */
export function createAttachmentFence() {
  let state = 'not-attempted';
  return {
    begin() {
      state = 'uncertain';
    },
    confirmAttached() {
      state = 'attached';
    },
    confirmDetached() {
      state = 'detached';
    },
    confirmNeverStarted() {
      state = 'not-attached';
    },
    snapshot() {
      return state;
    },
    assertCanCleanup() {
      if (state === 'uncertain' || state === 'attached') throw Error('PRIVATE_DISK_DETACH_REQUIRED_BEFORE_ENVIRONMENT_CLEANUP');
    },
  };
}
export async function reconcileFailedAttachment({
  imagePath,
  mountpoint,
  inspect,
  attempts = 3,
  pause = () => new Promise((resolve) => setTimeout(resolve, 200)),
}) {
  if (!Number.isSafeInteger(attempts) || attempts < 1 || attempts > 6) throw Error('PRIVATE_DISK_RECONCILE_BUDGET');
  for (let attempt = 0; attempt < attempts; attempt++) {
    let info;
    try {
      info = await inspect();
    } catch {
      if (attempt + 1 < attempts) await pause();
      continue;
    }
    const matches = (info.images ?? []).filter((image) => image['image-path'] === imagePath);
    if (matches.length > 1) throw Error('PRIVATE_DISK_ATTACH_OUTCOME_UNCERTAIN');
    if (matches.length === 1) {
      const entries = matches[0]['system-entities'] ?? [],
        mounted = entries.filter((entry) => entry['mount-point'] === mountpoint);
      const device = (mounted[0] ?? entries.find((entry) => /^\/dev\/disk\d+(s\d+)*$/.test(entry['dev-entry'] ?? '')))?.['dev-entry'];
      if (mounted.length > 1 || !/^\/dev\/disk\d+(s\d+)*$/.test(device ?? '')) throw Error('PRIVATE_DISK_ATTACH_OUTCOME_UNCERTAIN');
      return {
        device,
        target: mounted.length === 1 ? mountpoint : device,
        proof: 'exact-owned-image-path',
      };
    }
    if (attempt + 1 < attempts) await pause();
  }
  // Even repeated absence cannot prove a killed command's daemon will not attach later.
  throw Error('PRIVATE_DISK_ATTACH_OUTCOME_UNCERTAIN');
}
