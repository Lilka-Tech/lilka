import { Injectable, NotFoundException } from '@nestjs/common';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { execSync } from 'node:child_process';
import * as crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { on } from 'node:events';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import Database from 'bun:sqlite';

export interface BrowserProfile {
  browser: string;
  name: string;
  profilePath: string;
  avatarUrl?: string;
}

export interface ImportedCookie {
  domain: string;
  name: string;
  value: string;
  path: string;
  secure: boolean;
  httpOnly: boolean;
  expirationDate?: number;
}

export interface ImportedBookmark {
  title: string;
  url: string;
  folder?: string;
}

export interface ImportedHistory {
  title: string;
  url: string;
  visitCount: number;
  lastVisitTime: number;
}

interface PendingCommand {
  resolve: (value: any) => void;
  reject: (reason: any) => void;
  timer: NodeJS.Timeout;
}

@Injectable()
export class BrowserService {
  private readonly browserEmitter = new EventEmitter();
  private readonly pendingCommands = new Map<string, PendingCommand>();
  private commandCounter = 0;

  constructor(
    @InjectPinoLogger(BrowserService.name)
    private readonly logger: PinoLogger,
  ) {}

  /**
   * Detects installed Chromium browsers and their user profiles.
   */
  async detectProfiles(): Promise<BrowserProfile[]> {
    const profiles: BrowserProfile[] = [];
    const isMac = os.platform() === 'darwin';
    const isWindows = os.platform() === 'win32';

    const browsers = [
      {
        name: 'Chrome',
        macPath: 'Library/Application Support/Google/Chrome',
        winPath: 'Google/Chrome/User Data',
      },
      {
        name: 'Edge',
        macPath: 'Library/Application Support/Microsoft Edge',
        winPath: 'Microsoft/Edge/User Data',
      },
      {
        name: 'Brave',
        macPath: 'Library/Application Support/BraveSoftware/Brave-Browser',
        winPath: 'BraveSoftware/Brave-Browser/User Data',
      },
      {
        name: 'Vivaldi',
        macPath: 'Library/Application Support/Vivaldi',
        winPath: 'Vivaldi/User Data',
      },
    ];

    for (const b of browsers) {
      let basePath = '';
      if (isMac) {
        basePath = path.join(os.homedir(), b.macPath);
      } else if (isWindows && process.env.LOCALAPPDATA) {
        basePath = path.join(process.env.LOCALAPPDATA, b.winPath);
      } else {
        continue;
      }

      if (!fs.existsSync(basePath)) continue;

      // Scanning for Profile Folders (e.g. Default, Profile 1, Profile 2)
      try {
        const files = fs.readdirSync(basePath);
        for (const file of files) {
          const profilePath = path.join(basePath, file);
          const state = fs.statSync(profilePath);
          if (!state.isDirectory()) continue;

          // Standard Chromium profile indicators
          const hasPreferences = fs.existsSync(path.join(profilePath, 'Preferences'));
          const hasWebData = fs.existsSync(path.join(profilePath, 'Web Data'));
          
          if (hasPreferences || hasWebData || file === 'Default' || file.startsWith('Profile ')) {
            // Get profile actual name from Preferences if available
            let profileName = file;
            try {
              const prefPath = path.join(profilePath, 'Preferences');
              if (fs.existsSync(prefPath)) {
                const prefs = JSON.parse(fs.readFileSync(prefPath, 'utf-8'));
                if (prefs.profile && prefs.profile.name) {
                  profileName = prefs.profile.name;
                }
              }
            } catch (err) {
              this.logger.warn(`Failed to parse profile preferences in ${profilePath}: ${err}`);
            }

            profiles.push({
              browser: b.name,
              name: profileName,
              profilePath,
            });
          }
        }
      } catch (err) {
        this.logger.error(`Error scanning browser path ${basePath}: ${err}`);
      }
    }

    return profiles;
  }

  /**
   * Imports Cookies, Bookmarks, and History from a selected profile path.
   */
  async importProfile(
    browserName: string,
    profilePath: string,
    options: { cookies: boolean; bookmarks: boolean; history: boolean },
  ): Promise<{ cookies: ImportedCookie[]; bookmarks: ImportedBookmark[]; history: ImportedHistory[] }> {
    this.logger.info(`Starting import from browser=${browserName} path=${profilePath}`);
    
    let cookies: ImportedCookie[] = [];
    let bookmarks: ImportedBookmark[] = [];
    let history: ImportedHistory[] = [];

    if (!fs.existsSync(profilePath)) {
      throw new NotFoundException(`Profile directory not found at ${profilePath}`);
    }

    if (options.bookmarks) {
      bookmarks = await this.readBookmarks(profilePath);
    }

    if (options.history) {
      history = await this.readHistory(profilePath);
    }

    if (options.cookies) {
      cookies = await this.readCookies(browserName, profilePath);
    }

    return { cookies, bookmarks, history };
  }

  private async readBookmarks(profilePath: string): Promise<ImportedBookmark[]> {
    const list: ImportedBookmark[] = [];
    const bookmarksPath = path.join(profilePath, 'Bookmarks');
    if (!fs.existsSync(bookmarksPath)) return list;

    try {
      const data = JSON.parse(fs.readFileSync(bookmarksPath, 'utf-8'));
      const processNode = (node: any, folderName?: string) => {
        if (node.type === 'url') {
          list.push({
            title: node.name,
            url: node.url,
            folder: folderName,
          });
        } else if (node.type === 'folder' && node.children) {
          for (const child of node.children) {
            processNode(child, node.name);
          }
        }
      };

      if (data.roots) {
        for (const key of Object.keys(data.roots)) {
          processNode(data.roots[key]);
        }
      }
    } catch (err) {
      this.logger.error(`Failed to read bookmarks: ${err}`);
    }

    return list;
  }

  private async readHistory(profilePath: string): Promise<ImportedHistory[]> {
    const list: ImportedHistory[] = [];
    const historyPath = path.join(profilePath, 'History');
    if (!fs.existsSync(historyPath)) return list;

    // SQLite may lock if browser is running. Copy to a temp file.
    const tempPath = path.join(os.tmpdir(), `lilka-browser-history-${Date.now()}`);
    try {
      fs.copyFileSync(historyPath, tempPath);
      const db = new Database(tempPath);
      const rows = db.query('SELECT title, url, visit_count, last_visit_time FROM urls ORDER BY last_visit_time DESC LIMIT 200').all() as any[];

      for (const row of rows) {
        list.push({
          title: row.title || '',
          url: row.url || '',
          visitCount: row.visit_count || 0,
          // Chromium timestamps are microseconds since Jan 1, 1601
          lastVisitTime: Math.floor((row.last_visit_time - 11644473600000000) / 1000),
        });
      }
      db.close();
    } catch (err) {
      this.logger.error(`Failed to read history SQLite database: ${err}`);
    } finally {
      if (fs.existsSync(tempPath)) {
        try {
          fs.unlinkSync(tempPath);
        } catch { /* ignore */ }
      }
    }

    return list;
  }

  private async readCookies(browserName: string, profilePath: string): Promise<ImportedCookie[]> {
    const list: ImportedCookie[] = [];
    const cookiesPath = path.join(profilePath, 'Network', 'Cookies');
    const legacyCookiesPath = path.join(profilePath, 'Cookies');
    const actualCookiesPath = fs.existsSync(cookiesPath)
      ? cookiesPath
      : fs.existsSync(legacyCookiesPath)
      ? legacyCookiesPath
      : null;

    if (!actualCookiesPath) {
      this.logger.warn(`No cookies file found for profile: ${profilePath}`);
      return list;
    }

    const tempPath = path.join(os.tmpdir(), `lilka-browser-cookies-${Date.now()}`);
    try {
      fs.copyFileSync(actualCookiesPath, tempPath);

      // Decryption key setup (MacOS only logic for now since local run is Mac)
      const key = this.getEncryptionKey(browserName);
      if (!key) {
        this.logger.warn('Could not derive encryption key for cookies. Skipping cookie decryption.');
        return list;
      }

      const db = new Database(tempPath);
      const rows = db.query('SELECT host_key, name, value, encrypted_value, path, is_secure, is_httponly, expires_utc FROM cookies').all() as any[];

      for (const row of rows) {
        let value = row.value;
        const encryptedValue = row.encrypted_value as Buffer;

        if (encryptedValue && encryptedValue.length > 0) {
          try {
            value = this.decryptCookieValue(encryptedValue, key);
          } catch (decErr) {
            this.logger.warn(`Failed to decrypt cookie ${row.name} for ${row.host_key}: ${decErr}`);
            continue;
          }
        }

        list.push({
          domain: row.host_key || '',
          name: row.name || '',
          value: value || '',
          path: row.path || '/',
          secure: row.is_secure === 1,
          httpOnly: row.is_httponly === 1,
          expirationDate: row.expires_utc > 0 ? Math.floor((row.expires_utc - 11644473600000000) / 1000000) : undefined,
        });
      }
      db.close();
    } catch (err) {
      this.logger.error(`Failed to read cookies SQLite database: ${err}`);
    } finally {
      if (fs.existsSync(tempPath)) {
        try {
          fs.unlinkSync(tempPath);
        } catch { /* ignore */ }
      }
    }

    return list;
  }

  private getEncryptionKey(browserName: string): Buffer | null {
    if (os.platform() !== 'darwin') {
      // Stub for non-MacOS platforms
      return null;
    }

    try {
      let service = 'Google Chrome';
      let account = 'Chrome';

      if (browserName === 'Edge') {
        service = 'Microsoft Edge Safe Storage';
        account = 'Microsoft Edge';
      } else if (browserName === 'Brave') {
        service = 'Brave Safe Storage';
        account = 'Brave';
      } else if (browserName === 'Vivaldi') {
        service = 'Vivaldi Safe Storage';
        account = 'Vivaldi';
      } else {
        service = 'Chrome Safe Storage';
        account = 'Chrome';
      }

      // Query Keychain for Safe Storage password
      const password = execSync(
        `security find-generic-password -w -s "${service}" -a "${account}"`,
        { encoding: 'utf-8' }
      ).trim();

      if (!password) return null;

      // Key derivation PBKDF2: 16 bytes key length, 1003 iterations, salt = 'saltysalt'
      return crypto.pbkdf2Sync(password, 'saltysalt', 1003, 16, 'sha1');
    } catch (err) {
      this.logger.error(`Failed to get encryption key from Keychain: ${err}`);
      return null;
    }
  }

  private decryptCookieValue(encrypted: Buffer, key: Buffer): string {
    // macOS cookies are encrypted using AES-CBC-128.
    // The encrypted buffer format is:
    // Prefix 'v10' (3 bytes) + IV (16 bytes) + Encrypted Payload
    const prefix = encrypted.subarray(0, 3).toString('utf-8');
    if (prefix !== 'v10' && prefix !== 'v11') {
      // Unrecognized prefix
      return '';
    }

    const iv = encrypted.subarray(3, 19);
    const payload = encrypted.subarray(19);

    const decipher = crypto.createDecipheriv('aes-128-cbc', key, iv);
    decipher.setAutoPadding(true);
    let decrypted = decipher.update(payload).toString('utf-8');
    decrypted += decipher.final('utf-8');

    return decrypted;
  }

  /**
   * Triggers an automation command and returns a promise that resolves
   * when the client frontend reports the result.
   */
  async executeCommand(type: string, payload: any = {}, timeoutMs = 30000): Promise<any> {
    const commandId = `browser_cmd_${++this.commandCounter}_${Date.now()}`;
    this.logger.info(`Queueing browser commandId=${commandId} type=${type}`);

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingCommands.delete(commandId);
        reject(new Error(`Browser command ${type} timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      this.pendingCommands.set(commandId, { resolve, reject, timer });

      // Emit to subscription
      this.browserEmitter.emit('browser.command', {
        id: commandId,
        type,
        payload,
      });
    });
  }

  /**
   * Reports the result of a frontend-executed automation command.
   */
  reportCommandResult(commandId: string, success: boolean, data: any, error?: string) {
    const pending = this.pendingCommands.get(commandId);
    if (!pending) {
      this.logger.warn(`No pending automation command found for id=${commandId}`);
      return;
    }

    clearTimeout(pending.timer);
    this.pendingCommands.delete(commandId);

    if (success) {
      pending.resolve(data);
    } else {
      pending.reject(new Error(error || `Command execution failed on browser`));
    }
  }

  /**
   * Subscription generator for live browser command streams.
   */
  async *subscribeCommands(signal?: AbortSignal): AsyncGenerator<any> {
    const iterator = on(this.browserEmitter, 'browser.command') as AsyncIterableIterator<[any]>;
    const cleanup = () => {
      iterator.return?.();
    };

    signal?.addEventListener('abort', cleanup);

    try {
      for await (const [command] of iterator) {
        yield command;
      }
    } finally {
      signal?.removeEventListener('abort', cleanup);
      await iterator.return?.(undefined);
    }
  }
}
