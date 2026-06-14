import { hostname, userInfo } from 'node:os';
import CryptoJS from 'crypto-js';

const deriveKey = (): string => {
  const user = userInfo().username;
  const host = hostname();
  return CryptoJS.SHA256(`lilka:oauth:${user}@${host}`).toString();
};

export const encryptToken = (plaintext: string): string => CryptoJS.AES.encrypt(plaintext, deriveKey()).toString();

export const decryptToken = (ciphertext: string): string => {
  const bytes = CryptoJS.AES.decrypt(ciphertext, deriveKey());
  return bytes.toString(CryptoJS.enc.Utf8);
};
