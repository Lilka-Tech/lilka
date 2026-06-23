import { useCallback, useEffect, useState } from 'react';

export function useMediaDevices() {
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);

  const refreshDevices = useCallback(async () => {
    const devices = await navigator.mediaDevices.enumerateDevices();
    setAudioDevices(devices.filter((d) => d.kind === 'audioinput'));
  }, []);

  useEffect(() => {
    void refreshDevices();
  }, [refreshDevices]);

  return { audioDevices, refreshDevices };
}
