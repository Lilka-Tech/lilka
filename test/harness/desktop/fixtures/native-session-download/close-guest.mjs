/** A close request is not destruction; register before initiating it. */
export async function closeGuestAndWait(guest, { timeoutMs = 5000 } = {}) {
  if (guest.isDestroyed()) return;
  await new Promise((resolve, reject) => {
    let timer;
    const done = () => {
      clearTimeout(timer);
      guest.removeListener('destroyed', done);
      resolve();
    };
    guest.once('destroyed', done);
    timer = setTimeout(() => {
      guest.removeListener('destroyed', done);
      reject(Error('NATIVE_DOWNLOAD_GUEST_DESTROY_NOT_CONFIRMED'));
    }, timeoutMs);
    try {
      guest.close();
    } catch (error) {
      clearTimeout(timer);
      guest.removeListener('destroyed', done);
      reject(error);
    }
  });
}
